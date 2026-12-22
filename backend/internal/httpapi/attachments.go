package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path"
	"reflect"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/thi-taramisu/taramisu/backend/internal/auth"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/httpapi/handlers"
)

const maxAttachmentSize = 10 << 20

type ObjectStore interface {
	Put(context.Context, string, string, int64, io.ReadSeeker) error
	Get(context.Context, string) (io.ReadCloser, error)
	Delete(context.Context, string) error
}

type Attachments struct {
	queries *db.Queries
	objects ObjectStore
}

func NewAttachments(queries *db.Queries, objects ObjectStore) *Attachments {
	return &Attachments{queries: queries, objects: objects}
}

type attachmentMetadata struct {
	ID          string `json:"id" format:"uuid"`
	ProjectID   string `json:"project_id" format:"uuid"`
	ItemID      string `json:"item_definition_id,omitempty" format:"uuid"`
	AssetID     string `json:"asset_id,omitempty" format:"uuid"`
	DamageID    string `json:"damage_scenario_id,omitempty" format:"uuid"`
	ThreatID    string `json:"threat_scenario_id,omitempty" format:"uuid"`
	AttackID    string `json:"attack_path_id,omitempty" format:"uuid"`
	FileName    string `json:"file_name"`
	ContentType string `json:"content_type"`
	SizeBytes   int64  `json:"size_bytes"`
	SHA256      string `json:"sha256"`
	// UploadedBy is omitted once the uploader's account was deleted (account sync).
	UploadedBy *string   `json:"uploaded_by,omitempty" format:"uuid"`
	CreatedAt  time.Time `json:"created_at"`
}

func metadata(a db.Attachment) attachmentMetadata {
	out := attachmentMetadata{
		ID: a.ID.String(), ProjectID: a.ProjectID.String(), ItemID: optionalUUID(a.ItemDefinitionID),
		AssetID: optionalUUID(a.AssetID), DamageID: optionalUUID(a.DamageScenarioID), ThreatID: optionalUUID(a.ThreatScenarioID),
		AttackID: optionalUUID(a.AttackPathID), FileName: a.FileName, ContentType: a.ContentType,
		SizeBytes: a.SizeBytes, SHA256: a.Sha256, CreatedAt: a.CreatedAt.Time,
	}
	if a.UploadedBy.Valid {
		id := a.UploadedBy.String()
		out.UploadedBy = &id
	}
	return out
}

func optionalUUID(id pgtype.UUID) string {
	if !id.Valid {
		return ""
	}
	return id.String()
}

// attachmentParent is an element of a project that has its own attachments below
// /api/v1/projects/{project_id}/{segment}/{param}/attachments.
type attachmentParent struct {
	segment, param, resource, notFound, constraint string
	project                                        func(*db.Queries, context.Context, pgtype.UUID) (pgtype.UUID, error)
	set                                            func(*db.CreateAttachmentParams, pgtype.UUID)
}

var attachmentParents = []attachmentParent{
	{"item-definitions", "item_id", "item", "item definition not found", "attachment_item_definition_fkey", (*db.Queries).ProjectIDForItemDefinition,
		func(p *db.CreateAttachmentParams, id pgtype.UUID) { p.ItemDefinitionID = id }},
	{"assets", "asset_id", "asset", "asset not found", "attachment_asset_fkey", (*db.Queries).ProjectIDForAsset,
		func(p *db.CreateAttachmentParams, id pgtype.UUID) { p.AssetID = id }},
	{"damage-scenarios", "damage_scenario_id", "damage scenario", "damage scenario not found", "attachment_damage_scenario_fkey", (*db.Queries).ProjectIDForDamageScenario,
		func(p *db.CreateAttachmentParams, id pgtype.UUID) { p.DamageScenarioID = id }},
	{"threat-scenarios", "threat_scenario_id", "threat scenario", "threat scenario not found", "attachment_threat_scenario_fkey", (*db.Queries).ProjectIDForThreatScenario,
		func(p *db.CreateAttachmentParams, id pgtype.UUID) { p.ThreatScenarioID = id }},
	{"attack-paths", "attack_path_id", "attack path", "attack path not found", "attachment_attack_path_fkey", (*db.Queries).ProjectIDForAttackPath,
		func(p *db.CreateAttachmentParams, id pgtype.UUID) { p.AttackPathID = id }},
}

func registerAttachments(api huma.API, h *Attachments, access handlers.ProjectAccessStore) {
	const project = "/api/v1/projects/{project_id}"
	registerAttachmentRoutes(api, h, access, project+"/attachments", "", "project", nil)
	for i := range attachmentParents {
		parent := &attachmentParents[i]
		idPrefix := strings.ReplaceAll(parent.resource, " ", "-") + "-"
		registerAttachmentRoutes(api, h, access, project+"/"+parent.segment+"/{"+parent.param+"}/attachments", idPrefix, parent.resource, parent)
	}
}

func registerAttachmentRoutes(api huma.API, h *Attachments, access handlers.ProjectAccessStore, base, idPrefix, resource string, parent *attachmentParent) {
	for _, route := range []struct{ method, suffix, action, summary string }{
		{http.MethodPost, "", "upload", "Upload one multipart file (field file), up to 10 MiB; PDF, PNG, JPEG, GIF, WebP or plain text"},
		{http.MethodGet, "", "list", "List " + resource + " attachments"},
		{http.MethodGet, "/{attachment_id}", "download", "Download an attachment"},
		{http.MethodDelete, "/{attachment_id}", "delete", "Delete an attachment"},
	} {
		member := route.suffix != ""
		operationID := route.action + "-" + idPrefix + "attachment"
		if route.action == "list" {
			operationID += "s"
		}
		op := huma.Operation{Method: route.method, Path: base + route.suffix, OperationID: operationID, Summary: route.summary, Security: []map[string][]string{{"bearer": {}}},
			Parameters: []*huma.Param{attachmentIDParam("project_id")},
			Responses:  map[string]*huma.Response{"400": {Description: "Invalid request"}, "401": {Description: "Authentication required"}, "422": {Description: "Invalid project ID"}, "404": {Description: "Not found"}, "503": {Description: "Database unavailable"}},
		}
		schema := api.OpenAPI().Components.Schemas.Schema(reflect.TypeOf(attachmentMetadata{}), true, "Attachment")
		if parent != nil {
			op.Parameters = append(op.Parameters, attachmentIDParam(parent.param))
			op.Responses["422"].Description = "Invalid project or " + resource + " ID"
		}
		if member {
			op.Parameters = append(op.Parameters, attachmentIDParam("attachment_id"))
		}
		switch route.action {
		case "upload":
			op.Responses["500"] = &huma.Response{Description: "Storage operation failed"}
			op.RequestBody = &huma.RequestBody{Required: true, Content: map[string]*huma.MediaType{"multipart/form-data": {Schema: &huma.Schema{Type: "object", Required: []string{"file"}, Properties: map[string]*huma.Schema{"file": {Type: "string", Format: "binary"}}}}}}
			op.Responses["201"] = &huma.Response{Description: "Created", Content: map[string]*huma.MediaType{"application/json": {Schema: schema}}}
			op.Responses["413"] = &huma.Response{Description: "File exceeds 10 MiB"}
			op.Responses["415"] = &huma.Response{Description: "Unsupported file type"}
		case "list":
			op.Parameters = append(op.Parameters, &huma.Param{Name: "limit", In: "query", Schema: &huma.Schema{Type: "integer", Default: 100}}, &huma.Param{Name: "offset", In: "query", Schema: &huma.Schema{Type: "integer", Default: 0}})
			op.Responses["200"] = &huma.Response{Description: "Attachments (limit 1–100, offset >= 0)", Content: map[string]*huma.MediaType{"application/json": {Schema: &huma.Schema{Type: "array", Items: schema}}}}
		case "download":
			op.Responses["500"] = &huma.Response{Description: "Storage operation failed"}
			op.Parameters = append(op.Parameters, &huma.Param{Name: "If-None-Match", In: "header", Schema: &huma.Schema{Type: "string"}})
			op.Responses["200"] = &huma.Response{Description: "File bytes; ETag is quoted SHA-256; Cache-Control: private, no-cache", Content: map[string]*huma.MediaType{"application/octet-stream": {Schema: &huma.Schema{Type: "string", Format: "binary"}}}}
			op.Responses["304"] = &huma.Response{Description: "Unchanged; authorization revalidated"}
		case "delete":
			op.Responses["204"] = &huma.Response{Description: "Deleted"}
			op.Responses["202"] = &huma.Response{Description: "Deletion accepted; attachment is hidden and cleanup will retry automatically"}
		}
		permission := handlers.PermRead
		if route.method == http.MethodPost || route.method == http.MethodDelete {
			permission = handlers.PermEdit
			op.Responses["409"] = &huma.Response{Description: "Project is archived"}
		}
		op.Responses["403"] = &huma.Response{Description: "Insufficient project role"}
		handlers.RegisterRaw(api, op, handlers.InProject(access, handlers.ScopeProject("project_id"), permission), func(ctx huma.Context) {
			r, w := humachi.Unwrap(ctx)
			h.serve(w, r, auth.UserFromContext(r.Context()).ID, parent)
		})
	}
}

func attachmentIDParam(name string) *huma.Param {
	return &huma.Param{Name: name, In: "path", Required: true, Schema: &huma.Schema{Type: "string", Format: "uuid"}}
}

func attachmentError(w http.ResponseWriter, code int, message string) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(huma.NewError(code, message)); err != nil {
		slog.Warn("write attachment error", "error", err)
	}
}
func attachmentJSON(w http.ResponseWriter, code int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		slog.Warn("write attachment response", "error", err)
	}
}
func parseUUID(s string) (pgtype.UUID, error) {
	u, err := uuid.Parse(s)
	return pgtype.UUID{Bytes: u, Valid: err == nil}, err
}

func (h *Attachments) serve(w http.ResponseWriter, r *http.Request, userID string, parent *attachmentParent) {
	w.Header().Set("Cache-Control", "no-store")
	if h == nil {
		attachmentError(w, 503, "attachments unavailable")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	r = r.WithContext(ctx)
	project, err := parseUUID(chi.URLParam(r, "project_id"))
	if err != nil {
		attachmentError(w, 400, "invalid project ID")
		return
	}
	user, err := parseUUID(userID)
	if err != nil {
		attachmentError(w, 401, "authentication required")
		return
	}
	var element pgtype.UUID
	if parent != nil {
		element, err = parseUUID(chi.URLParam(r, parent.param))
		if err != nil {
			attachmentError(w, 422, "invalid "+parent.resource+" ID")
			return
		}
		elementProject, err := parent.project(h.queries, ctx, element)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			attachmentError(w, 503, "database unavailable")
			return
		}
		if errors.Is(err, pgx.ErrNoRows) || elementProject != project {
			attachmentError(w, 404, parent.notFound)
			return
		}
	}
	if r.Method == http.MethodPost {
		h.upload(w, r, project, parent, element, user)
		return
	}
	if chi.URLParam(r, "attachment_id") == "" {
		limit, offset := int64(100), int64(0)
		for key, target := range map[string]*int64{"limit": &limit, "offset": &offset} {
			if s := r.URL.Query().Get(key); s != "" {
				v, e := strconv.ParseInt(s, 10, 32)
				if e != nil {
					attachmentError(w, 400, "invalid pagination")
					return
				}
				*target = v
			}
		}
		if limit < 1 || limit > 100 || offset < 0 {
			attachmentError(w, 400, "invalid pagination")
			return
		}
		rows, e := h.queries.ListAttachments(ctx, db.ListAttachmentsParams{ProjectID: project, ParentID: element, Limit: int32(limit), Offset: int32(offset)})
		if e != nil {
			attachmentError(w, 503, "database unavailable")
			return
		}
		out := make([]attachmentMetadata, 0, len(rows))
		for _, a := range rows {
			out = append(out, metadata(a))
		}
		attachmentJSON(w, 200, out)
		return
	}
	id, err := parseUUID(chi.URLParam(r, "attachment_id"))
	if err != nil {
		attachmentError(w, 400, "invalid attachment ID")
		return
	}
	a, err := h.queries.GetAttachment(ctx, db.GetAttachmentParams{ProjectID: project, ParentID: element, ID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		attachmentError(w, 404, "not found")
		return
	}
	if err != nil {
		attachmentError(w, 503, "database unavailable")
		return
	}
	key := uuid.UUID(a.S3ObjectKey.Bytes).String()
	if r.Method == http.MethodDelete {
		// Persist intent before touching storage. Cleanup survives request/process failure.
		affected, err := h.queries.MarkAttachmentDeleting(ctx, db.MarkAttachmentDeletingParams{ProjectID: project, ParentID: element, ID: id})
		if err != nil {
			attachmentError(w, 503, "database unavailable")
			return
		}
		if affected == 0 {
			attachmentError(w, 404, "not found")
			return
		}
		if err := h.finishDeletion(ctx, a); err != nil {
			slog.Warn("attachment deletion queued for retry", "id", uuid.UUID(id.Bytes).String(), "error", err)
			w.WriteHeader(http.StatusAccepted)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if a.DeletePending {
		attachmentError(w, 404, "not found")
		return
	}

	etag := `"` + a.Sha256 + `"`
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, no-cache")
	w.Header().Set("Vary", "Authorization")
	for _, tag := range strings.Split(r.Header.Get("If-None-Match"), ",") {
		tag = strings.TrimSpace(tag)
		if tag == "*" || strings.TrimPrefix(tag, "W/") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
	}
	body, err := h.objects.Get(ctx, key)
	if err != nil {
		slog.Error("attachment storage operation failed", "error", err)
		attachmentError(w, http.StatusInternalServerError, "storage unavailable")
		return
	}
	defer func() {
		if err := body.Close(); err != nil {
			slog.Warn("close attachment stream", "error", err)
		}
	}()
	w.Header().Set("Content-Type", a.ContentType)
	w.Header().Set("Content-Length", strconv.FormatInt(a.SizeBytes, 10))
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": a.FileName}))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if _, err = io.Copy(w, body); err != nil {
		slog.Warn("stream attachment", "error", err)
		panic(http.ErrAbortHandler)
	}
}

func (h *Attachments) upload(w http.ResponseWriter, r *http.Request, project pgtype.UUID, parent *attachmentParent, element, user pgtype.UUID) {
	r.Body = http.MaxBytesReader(w, r.Body, maxAttachmentSize+(64<<10))
	reader, err := r.MultipartReader()
	if err != nil {
		attachmentError(w, 400, "expected multipart/form-data")
		return
	}
	part, err := reader.NextPart()
	if err != nil {
		attachmentError(w, 400, "expected file field")
		return
	}
	name := part.FileName()
	if part.FormName() != "file" || name == "" || len(name) > 255 || strings.ContainsAny(name, `/\`) || strings.IndexFunc(name, unicode.IsControl) >= 0 || path.Base(name) != name {
		attachmentError(w, 400, "invalid file field or filename")
		return
	}
	if declared := part.Header.Get("Content-Type"); declared != "" {
		contentType, _, err := mime.ParseMediaType(declared)
		if err != nil || (contentType != "application/octet-stream" && !allowedAttachmentType(contentType)) {
			attachmentError(w, 415, "unsupported file type")
			return
		}
	}
	file, err := os.CreateTemp("", "taramisu-upload-*")
	if err != nil {
		slog.Error("attachment upload buffer failed", "error", err)
		attachmentError(w, http.StatusInternalServerError, "upload buffer unavailable")
		return
	}
	defer func() { _ = file.Close(); _ = os.Remove(file.Name()) }()
	hash := sha256.New()
	n, err := io.Copy(io.MultiWriter(file, hash), io.LimitReader(part, maxAttachmentSize+1))
	var tooLarge *http.MaxBytesError
	if n > maxAttachmentSize || errors.As(err, &tooLarge) {
		attachmentError(w, 413, "file exceeds 10 MiB")
		return
	}
	var fileError *os.PathError
	if errors.As(err, &fileError) && fileError.Op == "write" {
		slog.Error("attachment upload buffer failed", "error", err)
		attachmentError(w, http.StatusInternalServerError, "upload buffer unavailable")
		return
	}
	if err != nil || n == 0 {
		attachmentError(w, 400, "empty or incomplete file")
		return
	}
	if _, err = reader.NextPart(); !errors.Is(err, io.EOF) {
		if errors.As(err, &tooLarge) {
			attachmentError(w, 413, "request too large")
		} else {
			attachmentError(w, 400, "expected exactly one file")
		}
		return
	}
	sample := make([]byte, 512)
	count, err := file.ReadAt(sample, 0)
	if err != nil && !errors.Is(err, io.EOF) {
		slog.Error("attachment upload buffer failed", "error", err)
		attachmentError(w, http.StatusInternalServerError, "upload buffer unavailable")
		return
	}
	contentType := strings.Split(http.DetectContentType(sample[:count]), ";")[0]
	if !allowedAttachmentType(contentType) {
		attachmentError(w, 415, "unsupported file type")
		return
	}
	if _, err = file.Seek(0, io.SeekStart); err != nil {
		slog.Error("attachment upload buffer failed", "error", err)
		attachmentError(w, http.StatusInternalServerError, "upload buffer unavailable")
		return
	}
	key := uuid.New()
	// Persist intent before storage so failed or interrupted uploads remain recoverable.
	params := db.CreateAttachmentParams{
		ProjectID: project, FileName: name, ContentType: contentType, SizeBytes: n,
		Sha256: hex.EncodeToString(hash.Sum(nil)), S3ObjectKey: pgtype.UUID{Bytes: key, Valid: true}, UploadedBy: user,
	}
	location := "/api/v1/projects/" + project.String()
	if parent != nil {
		parent.set(&params, element)
		location += "/" + parent.segment + "/" + element.String()
	}
	a, err := h.queries.CreateAttachment(r.Context(), params)
	var constraintError *pgconn.PgError
	if errors.As(err, &constraintError) && constraintError.Code == "23503" {
		switch {
		case constraintError.ConstraintName == "attachment_project_id_fkey":
			attachmentError(w, http.StatusNotFound, "project no longer available")
			return
		case parent != nil && constraintError.ConstraintName == parent.constraint:
			attachmentError(w, http.StatusNotFound, parent.notFound)
			return
		}
	}
	if err != nil {
		attachmentError(w, 503, "database unavailable")
		return
	}
	if err = h.objects.Put(r.Context(), key.String(), contentType, n, file); err != nil {
		slog.Error("attachment storage operation failed", "error", err)
		attachmentError(w, http.StatusInternalServerError, "storage unavailable")
		return
	}
	a, err = h.queries.CompleteAttachmentUpload(r.Context(), db.CompleteAttachmentUploadParams{ID: a.ID, ProjectID: project})
	if errors.Is(err, pgx.ErrNoRows) {
		attachmentError(w, http.StatusNotFound, "upload no longer available")
		return
	}
	if err != nil {
		// An ambiguous database response may have committed. Never delete its object here.
		attachmentError(w, 503, "database unavailable")
		return
	}
	w.Header().Set("Location", location+"/attachments/"+a.ID.String())
	attachmentJSON(w, 201, metadata(a))
}

func allowedAttachmentType(contentType string) bool {
	switch contentType {
	case "application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain":
		return true
	default:
		return false
	}
}
