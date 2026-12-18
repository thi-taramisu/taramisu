package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/thi-taramisu/taramisu/backend/internal/auth/authtest"
	"github.com/thi-taramisu/taramisu/backend/internal/config"
	"github.com/thi-taramisu/taramisu/backend/internal/db"
	"github.com/thi-taramisu/taramisu/backend/internal/storage"
)

// Run against an isolated, migrated database and SeaweedFS with TEST_DATABASE_URL
// and TEST_S3_ENDPOINT/ACCESS_KEY/SECRET_KEY. Each test rolls back its metadata.
func TestAttachmentsIntegration(t *testing.T) {
	for _, key := range []string{"TEST_DATABASE_URL", "TEST_S3_ENDPOINT", "TEST_S3_ACCESS_KEY", "TEST_S3_SECRET_KEY"} {
		if os.Getenv(key) == "" {
			if os.Getenv("CI") != "" {
				t.Fatalf("%s is required in CI", key)
			}
			t.Skip("requires PostgreSQL and S3 test settings")
		}
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	cfg := config.S3Config{Endpoint: os.Getenv("TEST_S3_ENDPOINT"), Region: "us-east-1", Bucket: "test-" + uuid.NewString(), AccessKey: os.Getenv("TEST_S3_ACCESS_KEY"), SecretKey: os.Getenv("TEST_S3_SECRET_KEY"), UsePathStyle: true}
	client := s3.New(s3.Options{BaseEndpoint: &cfg.Endpoint, Region: cfg.Region, UsePathStyle: true, Credentials: credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, "")})
	if _, err = client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: &cfg.Bucket}); err != nil {
		t.Fatal(err)
	}
	defer func() {
		out, e := client.ListObjectsV2(ctx, &s3.ListObjectsV2Input{Bucket: &cfg.Bucket})
		if e != nil {
			t.Error(e)
			return
		}
		for _, o := range out.Contents {
			if _, e = client.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: &cfg.Bucket, Key: o.Key}); e != nil {
				t.Error(e)
			}
		}
		if _, e = client.DeleteBucket(ctx, &s3.DeleteBucketInput{Bucket: &cfg.Bucket}); e != nil {
			t.Error(e)
		}
	}()
	objects := storage.New(cfg)
	for _, scenario := range []string{"title-images", "flow", "item-flow", "insert-failure", "put-failure", "cancelled-upload", "complete-failure", "complete-ambiguous", "upload-restart", "upload-project-deleted", "upload-project-deleted-before-intent", "delete-db-failure", "delete-storage-failure", "delete-marker-failure", "delete-restart", "delete-replicas", "cleanup-batch", "delete-project-storage-failure", "delete-project-db-failure"} {
		t.Run(scenario, func(t *testing.T) {
			ctx := context.Background()
			tx, e := pool.Begin(ctx)
			if e != nil {
				t.Fatal(e)
			}
			defer func() { _ = tx.Rollback(ctx) }()
			exec := func(sql string, args ...any) {
				t.Helper()
				if _, e := tx.Exec(ctx, sql, args...); e != nil {
					t.Fatal(e)
				}
			}
			project, user, other, group := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
			exec("INSERT INTO tara_project(id,name) VALUES($1,'attachments test')", project)
			exec("INSERT INTO iam_user(id,external_iam_sub) VALUES($1,$1::uuid::text),($2,$2::uuid::text)", user, other)
			exec("INSERT INTO project_role_assignment(tara_project_id,user_id,project_role) VALUES($1,$2,'OWNER')", project, user)
			tracked := &trackedObjects{ObjectStore: objects}
			database := &deleteFailureDB{TxStarter: tx}
			h := NewAttachments(db.New(database), tracked)
			fixture := authtest.NewFixture(t, db.New(database))
			mux := New(db.NewStore(database), fixture.Manager, WithAttachments(h))
			if scenario == "title-images" {
				testProjectTitleImages(t, mux, fixture, h, tracked, project, user, other, exec)
				return
			}
			var groups []string
			if scenario == "cleanup-batch" {
				exec(`INSERT INTO attachment(id,project_id,file_name,content_type,size_bytes,sha256,s3_object_key,uploaded_by,delete_pending)
                      SELECT lpad(to_hex(n),32,'0')::uuid,$1,'pending','text/plain',1,repeat('a',64),gen_random_uuid(),$2,true
                      FROM generate_series(1,105) n`, project, user)
				exec("UPDATE attachment SET created_at=now()-interval '11 minutes' WHERE project_id=$1", project)
				if e = tx.QueryRow(ctx, "SELECT s3_object_key::text FROM attachment WHERE project_id=$1 ORDER BY id LIMIT 1", project).Scan(&tracked.failKey); e != nil {
					t.Fatal(e)
				}
				if e = h.cleanupPending(ctx); e != nil {
					t.Fatal(e)
				}
				var count int
				if e = tx.QueryRow(ctx, "SELECT count(*) FROM attachment WHERE project_id=$1", project).Scan(&count); e != nil || count != 1 {
					t.Fatalf("failed row starved later batches: %d %v", count, e)
				}
				if tracked.deletes != 105 {
					t.Fatalf("expected 105 attempts, got %d", tracked.deletes)
				}
				tracked.failKey = ""
				if e = h.cleanupPending(ctx); e != nil {
					t.Fatal(e)
				}
				if e = tx.QueryRow(ctx, "SELECT count(*) FROM attachment WHERE project_id=$1", project).Scan(&count); e != nil || count != 0 {
					t.Fatalf("retry incomplete: %d %v", count, e)
				}
				return
			}

			base := "/api/v1/projects/" + project + "/attachments"
			request := func(method, target, who string, data []byte, etag string) *httptest.ResponseRecorder {
				t.Helper()
				var body io.Reader = http.NoBody
				contentType := ""
				if data != nil {
					var b bytes.Buffer
					m := multipart.NewWriter(&b)
					part, e := m.CreateFormFile("file", "report.txt")
					if e != nil {
						t.Fatal(e)
					}
					if _, e = part.Write(data); e != nil {
						t.Fatal(e)
					}
					if e = m.Close(); e != nil {
						t.Fatal(e)
					}
					body = &b
					contentType = m.FormDataContentType()
				}
				requestCtx, cancel := context.WithCancel(ctx)
				defer cancel()
				if scenario == "cancelled-upload" {
					tracked.afterPut = cancel
				}
				r := httptest.NewRequestWithContext(requestCtx, method, target, body)
				r.Header.Set("Content-Type", contentType)
				r.Header.Set("If-None-Match", etag)
				if who != "" {
					r.Header.Set("Authorization", "Bearer "+fixture.Token(t, map[string]any{"sub": who, "taramisu_groups": groups}))
				}

				w := httptest.NewRecorder()
				mux.ServeHTTP(w, r)
				return w
			}
			check := func(w *httptest.ResponseRecorder, code int) {
				t.Helper()
				if w.Code != code {
					t.Fatalf("got %d want %d: %s", w.Code, code, w.Body.String())
				}
			}
			data := []byte("attachment content\n")
			if scenario == "item-flow" {
				item, sibling, foreignItem, foreignProject := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
				exec("INSERT INTO tara_project(id,name) VALUES($1,'other attachment project')", foreignProject)
				exec(`INSERT INTO item_definition(id,tara_project_id,display_number,name,scope_type)
					VALUES($1,$3,1,'item','ITEM'),($2,$3,2,'sibling','ITEM'),($4,$5,1,'foreign item','ITEM')`,
					item, sibling, project, foreignItem, foreignProject)
				itemPath := func(id string) string {
					return "/api/v1/projects/" + project + "/item-definitions/" + id
				}
				items := itemPath(item) + "/attachments"
				check(request("GET", items, "", nil, ""), 401)
				check(request("POST", items, other, data, ""), 404)
				check(request("GET", itemPath("invalid")+"/attachments", user, nil, ""), 422)
				check(request("GET", itemPath(uuid.NewString())+"/attachments", user, nil, ""), 404)
				check(request("POST", itemPath(foreignItem)+"/attachments", user, data, ""), 404)
				check(request("POST", items, user, []byte("<html>unsafe</html>"), ""), 415)
				check(request("POST", items, user, bytes.Repeat([]byte("x"), maxAttachmentSize+1), ""), 413)
				if tracked.key != "" {
					t.Fatal("rejected item uploads reached storage")
				}

				create := func(target string) (attachmentMetadata, string, string) {
					t.Helper()
					w := request("POST", target, user, data, "")
					check(w, 201)
					var meta attachmentMetadata
					if err := json.Unmarshal(w.Body.Bytes(), &meta); err != nil {
						t.Fatal(err)
					}
					if location := w.Header().Get("Location"); location != target+"/"+meta.ID {
						t.Fatalf("incorrect attachment location: %s", location)
					}
					return meta, w.Header().Get("Location"), tracked.key
				}
				projectMeta, projectLocation, projectKey := create(base)
				exec("UPDATE project_role_assignment SET project_role='EDITOR' WHERE tara_project_id=$1", project)
				first, firstLocation, firstKey := create(items)
				second, secondLocation, secondKey := create(items)
				if projectMeta.ItemID != "" || first.ItemID != item || second.ItemID != item {
					t.Fatal("incorrect attachment scope in metadata")
				}
				check(request("GET", base+"/"+first.ID, user, nil, ""), 404)
				check(request("DELETE", base+"/"+first.ID, user, nil, ""), 404)
				check(request("GET", items+"/"+projectMeta.ID, user, nil, ""), 404)
				check(request("GET", itemPath(sibling)+"/attachments/"+first.ID, user, nil, ""), 404)
				check(request("DELETE", itemPath(sibling)+"/attachments/"+first.ID, user, nil, ""), 404)

				exec("UPDATE project_role_assignment SET project_role='VIEWER' WHERE tara_project_id=$1", project)
				check(request("POST", items, user, data, ""), 403)
				check(request("DELETE", firstLocation, user, nil, ""), 403)
				check(request("GET", firstLocation, other, nil, ""), 404)
				download := request("GET", firstLocation, user, nil, "")
				check(download, 200)
				if !bytes.Equal(download.Body.Bytes(), data) {
					t.Fatal("item attachment download changed the file")
				}
				for target, expected := range map[string][]attachmentMetadata{
					items: {first, second}, base: {projectMeta}, itemPath(sibling) + "/attachments": {},
				} {
					list := request("GET", target, user, nil, "")
					check(list, 200)
					var entries []attachmentMetadata
					if err := json.Unmarshal(list.Body.Bytes(), &entries); err != nil || len(entries) != len(expected) {
						t.Fatalf("incorrect listing for %s: %s (%v)", target, list.Body.String(), err)
					}
					ids := make(map[string]bool, len(expected))
					for _, want := range expected {
						ids[want.ID] = true
					}
					for _, entry := range entries {
						if !ids[entry.ID] {
							t.Fatalf("unexpected attachment %s in %s", entry.ID, target)
						}
						delete(ids, entry.ID)
					}
				}

				requireDeleted := func(key string) {
					t.Helper()
					if body, err := objects.Get(ctx, key); err == nil {
						_ = body.Close()
						t.Fatalf("object %s still exists", key)
					}
				}
				exec("UPDATE project_role_assignment SET project_role='EDITOR' WHERE tara_project_id=$1", project)
				check(request("DELETE", firstLocation, user, nil, ""), 204)
				requireDeleted(firstKey)
				check(request("GET", firstLocation, user, nil, ""), 404)
				check(request("DELETE", itemPath(item), user, nil, ""), 204)
				check(request("GET", secondLocation, user, nil, ""), 404)
				check(request("GET", base+"/"+second.ID, user, nil, ""), 404)
				check(request("GET", projectLocation, user, nil, ""), 200)

				// The cleanup worker skips files younger than the upload grace period.
				exec("UPDATE attachment SET created_at=now()-interval '11 minutes' WHERE id=$1", second.ID)
				tracked.failDelete = true
				if err := h.cleanupPending(ctx); err != nil {
					t.Fatal(err)
				}
				var queuedKey string
				if err := tx.QueryRow(ctx, "SELECT s3_object_key::text FROM attachment WHERE id=$1 AND project_id IS NULL AND item_definition_id IS NULL", second.ID).Scan(&queuedKey); err != nil || queuedKey != secondKey {
					t.Fatalf("item deletion lost the pending storage key: %q %v", queuedKey, err)
				}
				exec("UPDATE project_role_assignment SET project_role='OWNER' WHERE tara_project_id=$1", project)
				check(request("DELETE", itemPath(sibling), user, nil, ""), 204)
				check(request("DELETE", "/api/v1/projects/"+project, user, nil, ""), 204)
				// Deleting a project hides it; the purge after the grace period queues its files.
				projectID, err := parseUUID(project)
				if err != nil {
					t.Fatal(err)
				}
				if _, err := db.New(database).PurgeDeletedTaraProject(ctx, db.PurgeDeletedTaraProjectParams{ID: projectID, Cutoff: pgtype.Timestamptz{Time: time.Now().Add(time.Hour), Valid: true}}); err != nil {
					t.Fatalf("purge project: %v", err)
				}
				exec("UPDATE attachment SET created_at=now()-interval '11 minutes' WHERE id=$1", projectMeta.ID)
				if err := NewAttachments(db.New(database), objects).cleanupPending(ctx); err != nil {
					t.Fatal(err)
				}
				requireDeleted(secondKey)
				requireDeleted(projectKey)
				var count int
				if err := tx.QueryRow(ctx, "SELECT count(*) FROM attachment WHERE id IN ($1,$2,$3)", first.ID, second.ID, projectMeta.ID).Scan(&count); err != nil || count != 0 {
					t.Fatalf("attachment metadata was not removed: %d %v", count, err)
				}
				return
			}
			if scenario == "upload-project-deleted-before-intent" {
				database.beforeCreate = func() { exec("DELETE FROM tara_project WHERE id=$1", project) }
				check(request("POST", base, user, data, ""), 404)
				if tracked.key != "" || tracked.deletes != 0 {
					t.Fatal("storage touched after project disappeared")
				}
				return
			}
			if scenario == "upload-project-deleted" {
				tracked.afterPut = func() { exec("DELETE FROM tara_project WHERE id=$1", project) }
				check(request("POST", base, user, data, ""), 404)
				var orphaned bool
				if e = tx.QueryRow(ctx, "SELECT project_id IS NULL AND delete_pending FROM attachment WHERE s3_object_key=$1", tracked.key).Scan(&orphaned); e != nil || !orphaned {
					t.Fatalf("lost cleanup intent: %v %v", orphaned, e)
				}
				if e = h.cleanupPending(ctx); e != nil {
					t.Fatal(e)
				}
				if tracked.deletes != 0 {
					t.Fatal("fresh orphan bypassed upload grace")
				}
				exec("UPDATE attachment SET created_at=now()-interval '11 minutes' WHERE s3_object_key=$1", tracked.key)
				if e = h.cleanupPending(ctx); e != nil {
					t.Fatal(e)
				}
				var count int
				if e = tx.QueryRow(ctx, "SELECT count(*) FROM attachment WHERE s3_object_key=$1", tracked.key).Scan(&count); e != nil || count != 0 {
					t.Fatalf("orphan not cleaned: %d %v", count, e)
				}
				if body, e := objects.Get(ctx, tracked.key); e == nil {
					_ = body.Close()
					t.Fatal("orphaned object")
				}
				return
			}
			if scenario != "flow" && !strings.HasPrefix(scenario, "delete-") {
				database.failInsert = scenario == "insert-failure"
				database.failComplete = scenario == "complete-failure" || scenario == "upload-restart"
				database.ambiguousComplete = scenario == "complete-ambiguous"
				tracked.failPut = scenario == "put-failure"
				tracked.beforePut = func() {
					var pending bool
					if e = tx.QueryRow(ctx, "SELECT delete_pending FROM attachment WHERE s3_object_key=$1", tracked.key).Scan(&pending); e != nil || !pending {
						t.Fatalf("upload intent missing before storage: %v %v", pending, e)
					}
					if e = h.cleanupPending(ctx); e != nil {
						t.Fatal(e)
					}
					if tracked.deletes != 0 {
						t.Fatal("cleanup touched an active upload")
					}
					if scenario == "cancelled-upload" {
						if e = tx.Commit(ctx); e != nil {
							t.Fatal(e)
						}
						database.TxStarter = pool
						t.Cleanup(func() {
							_, _ = pool.Exec(ctx, "DELETE FROM attachment WHERE project_id=$1", project)
							_, _ = pool.Exec(ctx, "DELETE FROM tara_project WHERE id=$1", project)
							_, _ = pool.Exec(ctx, "DELETE FROM iam_user WHERE id=$1 OR id=$2", user, other)
						})
					}
				}
				status := 503
				if scenario == "put-failure" {
					status = 500
				}
				check(request("POST", base, user, data, ""), status)
				if tracked.deletes != 0 {
					t.Fatal("error path deleted an object")
				}
				if scenario == "insert-failure" {
					if tracked.key != "" {
						t.Fatal("storage touched before intent persisted")
					}
					return
				}
				if scenario == "complete-ambiguous" {
					exec("UPDATE attachment SET created_at=now()-interval '11 minutes' WHERE project_id=$1", project)
					if e = h.cleanupPending(ctx); e != nil {
						t.Fatal(e)
					}
					if tracked.deletes != 0 {
						t.Fatal("ambiguous success deleted a visible object")
					}
					listed := request("GET", base, user, nil, "")
					check(listed, 200)
					if listed.Body.String() == "[]\n" {
						t.Fatal("committed attachment hidden")
					}
					body, e := objects.Get(ctx, tracked.key)
					if e != nil {
						t.Fatal(e)
					}
					_ = body.Close()
					return
				}
				listed := request("GET", base, user, nil, "")
				check(listed, 200)
				if listed.Body.String() != "[]\n" {
					t.Fatal("pending upload visible")
				}
				if _, e = database.Exec(ctx, "UPDATE attachment SET created_at=now()-interval '11 minutes' WHERE project_id=$1", project); e != nil {
					t.Fatal(e)
				}
				cleanupDB := database.TxStarter
				if scenario == "upload-restart" {
					if e = tx.Commit(ctx); e != nil {
						t.Fatal(e)
					}
					cleanupDB = pool
					t.Cleanup(func() {
						_, _ = pool.Exec(ctx, "DELETE FROM tara_project WHERE id=$1", project)
						_, _ = pool.Exec(ctx, "DELETE FROM iam_user WHERE id=$1 OR id=$2", user, other)
					})
				}
				restarted := NewAttachments(db.New(cleanupDB), tracked)
				tracked.failDelete = true
				if e = restarted.cleanupPending(ctx); e != nil {
					t.Fatal(e)
				}
				var count int
				if e = cleanupDB.QueryRow(ctx, "SELECT count(*) FROM attachment WHERE project_id=$1", project).Scan(&count); e != nil || count != 1 {
					t.Fatalf("lost durable intent: %d %v", count, e)
				}
				tracked.failDelete = false
				if e = restarted.cleanupPending(ctx); e != nil {
					t.Fatal(e)
				}
				if e = cleanupDB.QueryRow(ctx, "SELECT count(*) FROM attachment WHERE project_id=$1", project).Scan(&count); e != nil || count != 0 {
					t.Fatalf("intent not cleaned: %d %v", count, e)
				}
				if body, e := objects.Get(ctx, tracked.key); e == nil {
					_ = body.Close()
					t.Fatal("orphaned object")
				}
				return
			}

			check(request("GET", base, "", nil, ""), 401)
			check(request("POST", base, other, data, ""), 404)
			check(request("GET", base, other, nil, ""), 404)
			check(request("GET", base+"?limit=101", user, nil, ""), 400)
			check(request("GET", base+"?offset=-1", user, nil, ""), 400)
			check(request("GET", base+"?limit=abc", user, nil, ""), 400)
			check(request("GET", "/api/v1/projects/not-a-uuid/attachments", user, nil, ""), 422)
			check(request("GET", base+"/not-a-uuid", user, nil, ""), 400)
			check(request("GET", base+"/"+uuid.NewString(), user, nil, ""), 404)
			check(request("POST", base, user, []byte{}, ""), 400)
			check(request("POST", base, user, []byte("<html>unsafe</html>"), ""), 415)
			check(request("POST", base, user, bytes.Repeat([]byte("x"), maxAttachmentSize+1), ""), 413)
			if tracked.key != "" {
				t.Fatal("invalid uploads reached storage")
			}
			w := request("POST", base, user, data, "")
			check(w, 201)
			location := w.Header().Get("Location")
			var meta attachmentMetadata
			if e = json.Unmarshal(w.Body.Bytes(), &meta); e != nil {
				t.Fatal(e)
			}
			hash := sha256.Sum256(data)
			if meta.SHA256 != hex.EncodeToString(hash[:]) || meta.SizeBytes != int64(len(data)) {
				t.Fatal("incorrect metadata")
			}
			if _, e = uuid.Parse(tracked.key); e != nil {
				t.Fatal("object key is not a UUID")
			}
			if strings.Contains(w.Body.String(), tracked.key) {
				t.Fatal("storage key exposed")
			}
			w = request("GET", location, user, nil, "")
			check(w, 200)
			if !bytes.Equal(w.Body.Bytes(), data) || w.Header().Get("Cache-Control") != "private, no-cache" || w.Header().Get("X-Content-Type-Options") != "nosniff" {
				t.Fatal("incorrect download")
			}
			etag := w.Header().Get("ETag")
			if w.Header().Get("Content-Disposition") != "attachment; filename=report.txt" {
				t.Fatal("unsafe download disposition")
			}
			check(request("GET", location, user, nil, `"different"`), 200)
			listed := request("GET", base+"?limit=1", user, nil, "")
			check(listed, 200)
			var entries []attachmentMetadata
			if e = json.Unmarshal(listed.Body.Bytes(), &entries); e != nil || len(entries) != 1 || entries[0].ID != meta.ID {
				t.Fatalf("incorrect listing: %s %v", listed.Body.String(), e)
			}
			listed = request("GET", base+"?offset=1", user, nil, "")
			check(listed, 200)
			if listed.Body.String() != "[]\n" {
				t.Fatal("incorrect pagination")
			}
			tracked.failGet = true
			check(request("GET", location, user, nil, ""), 500)
			tracked.failGet = false
			for _, tag := range []string{etag, "W/" + etag, `"other", ` + etag, "*"} {
				w = request("GET", location, user, nil, tag)
				check(w, 304)
				if w.Body.Len() != 0 {
					t.Fatal("304 has body")
				}
			}
			check(request("GET", strings.Replace(location, project, uuid.NewString(), 1), user, nil, ""), 404)
			if strings.HasPrefix(scenario, "delete-") {
				projectDeletion := strings.HasPrefix(scenario, "delete-project-")
				// Commit the fixture: a fresh handler must recover using persisted state.
				if e = tx.Commit(ctx); e != nil {
					t.Fatal(e)
				}
				database.TxStarter = pool
				t.Cleanup(func() {
					if _, e := pool.Exec(ctx, "DELETE FROM attachment WHERE id=$1", meta.ID); e != nil {
						t.Error(e)
					}
					for _, q := range []string{"DELETE FROM attachment WHERE project_id=$1", "DELETE FROM tara_project WHERE id=$1"} {
						if _, e := pool.Exec(ctx, q, project); e != nil {
							t.Error(e)
						}
					}
					if _, e := pool.Exec(ctx, "DELETE FROM iam_user WHERE id=$1 OR id=$2", user, other); e != nil {
						t.Error(e)
					}
				})
				database.fail = scenario == "delete-db-failure" || scenario == "delete-project-db-failure"
				database.failMark = scenario == "delete-marker-failure"
				tracked.failDelete = scenario == "delete-storage-failure" || scenario == "delete-project-storage-failure"
				if scenario == "delete-marker-failure" {
					check(request("DELETE", location, user, nil, ""), 503)
					check(request("GET", location, user, nil, ""), 200)
					if tracked.deletes != 0 {
						t.Fatal("storage touched before durable deletion intent")
					}
					database.failMark = false
				}
				switch scenario {
				case "delete-project-storage-failure", "delete-project-db-failure":
					// Deleting a project hides it; the purge after the grace period queues the file
					// without contacting S3.
					check(request("DELETE", "/api/v1/projects/"+project, other, nil, ""), 404)
					check(request("DELETE", "/api/v1/projects/"+project, user, nil, ""), 204)
					id, err := parseUUID(project)
					if err != nil {
						t.Fatal(err)
					}
					if _, err := db.New(pool).PurgeDeletedTaraProject(ctx, db.PurgeDeletedTaraProjectParams{ID: id, Cutoff: pgtype.Timestamptz{Time: time.Now().Add(time.Hour), Valid: true}}); err != nil {
						t.Fatalf("purge project: %v", err)
					}
					if tracked.deletes != 0 {
						t.Fatal("project deletion contacted storage before cleanup")
					}
				case "delete-restart", "delete-replicas":
					// Simulate a process dying after the durable marker, before S3 deletion.
					if _, e = pool.Exec(ctx, "UPDATE attachment SET delete_pending=true WHERE id=$1", meta.ID); e != nil {
						t.Fatal(e)
					}
				case "delete-marker-failure":
					tracked.failDelete = true
					check(request("DELETE", location, user, nil, ""), 202)
				default:
					check(request("DELETE", location, user, nil, ""), 202)
				}
				listed := request("GET", base, user, nil, "")
				if projectDeletion {
					check(listed, 404)
				} else {
					check(listed, 200)
				}
				if !projectDeletion && listed.Body.String() != "[]\n" {
					t.Fatalf("pending attachment visible: %s", listed.Body.String())
				}
				check(request("GET", location, user, nil, ""), 404)
				check(request("GET", location, user, nil, etag), 404)
				if _, e = pool.Exec(ctx, "UPDATE attachment SET created_at=now()-interval '11 minutes' WHERE id=$1", meta.ID); e != nil {
					t.Fatal(e)
				}
				// The retry loop also tolerates a still-failing dependency.
				if scenario != "delete-restart" && scenario != "delete-replicas" {
					if e = h.cleanupPending(ctx); e != nil {
						t.Fatal(e)
					}
				}
				if projectDeletion {
					var key string
					if e = pool.QueryRow(ctx, "SELECT s3_object_key::text FROM attachment WHERE id=$1 AND project_id IS NULL", meta.ID).Scan(&key); e != nil || key != tracked.key {
						t.Fatalf("failed cleanup lost the object's key: %q %v", key, e)
					}
					if tracked.failDelete {
						body, err := objects.Get(ctx, key)
						if err != nil {
							t.Fatalf("object missing before successful cleanup: %v", err)
						}
						_ = body.Close()
					}
				}
				database.fail = false
				tracked.failDelete = false
				// Fresh handler and storage client emulate application restart. Stop after
				// the successful metadata delete, exercising startup retry and shutdown.
				workerCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
				defer cancel()
				recoveredDB := &deleteFailureDB{TxStarter: pool, afterDelete: cancel}
				restarted := NewAttachments(db.New(recoveredDB), storage.New(cfg))
				if scenario == "delete-replicas" {
					results := make(chan error, 2)
					for range 2 {
						go func() { results <- NewAttachments(db.New(pool), storage.New(cfg)).cleanupPending(workerCtx) }()
					}
					for range 2 {
						if e = <-results; e != nil {
							t.Fatal(e)
						}
					}
				} else {
					restarted.RunCleanup(workerCtx)
				}
				var count int
				if e = pool.QueryRow(ctx, "SELECT count(*) FROM attachment WHERE id=$1", meta.ID).Scan(&count); e != nil || count != 0 {
					t.Fatalf("pending deletion not recovered: %d %v", count, e)
				}
				if body, e := objects.Get(ctx, tracked.key); e == nil {
					_ = body.Close()
					t.Fatal("object not removed")
				}
				check(request("GET", location, user, nil, etag), 404)
				return
			}
			for _, role := range []string{"VIEWER", "EDITOR", "OWNER"} {
				exec("UPDATE project_role_assignment SET project_role=$1 WHERE tara_project_id=$2", role, project)
				check(request("GET", location, user, nil, ""), 200)
				check(request("GET", base, user, nil, ""), 200)
				if role == "VIEWER" {
					check(request("POST", base, user, data, ""), 403)
					check(request("DELETE", location, user, nil, ""), 403)
				} else {
					created := request("POST", base, user, data, "")
					check(created, 201)
					check(request("DELETE", created.Header().Get("Location"), user, nil, ""), 204)
				}
			}
			exec("DELETE FROM project_role_assignment WHERE tara_project_id=$1", project)
			check(request("GET", location, user, nil, etag), 404)
			exec("INSERT INTO iam_group(id,external_iam_group_id) VALUES($1,$1::uuid::text)", group)
			groups = []string{group}
			exec("INSERT INTO project_role_assignment(tara_project_id,group_id,project_role) VALUES($1,$2,'EDITOR')", project, group)
			check(request("GET", location, user, nil, ""), 200)
			groups = nil
			check(request("GET", location, user, nil, etag), 404)
			groups = []string{group}
			// Storage failure keeps a durable marker and hides the attachment until retry.
			tracked.failDelete = true
			check(request("DELETE", location, user, nil, ""), 202)
			check(request("GET", location, user, nil, etag), 404)
			listed = request("GET", base, user, nil, "")
			check(listed, 200)
			if strings.Contains(listed.Body.String(), meta.ID) {
				t.Fatal("pending attachment was listed")
			}
			tracked.failDelete = false
			check(request("DELETE", location, user, nil, ""), 204)
			check(request("GET", location, user, nil, ""), 404)
			check(request("DELETE", location, user, nil, ""), 404)

		})
	}
}

type trackedObjects struct {
	ObjectStore
	key        string
	failKey    string
	failDelete bool
	deletes    int
	failPut    bool
	failGet    bool
	beforePut  func()
	afterPut   func()
}

func (s *trackedObjects) Put(ctx context.Context, key, kind string, size int64, r io.ReadSeeker) error {
	s.key = key
	if s.beforePut != nil {
		s.beforePut()
	}
	err := s.ObjectStore.Put(ctx, key, kind, size, r)
	if err == nil && s.afterPut != nil {
		s.afterPut()
	}
	if err == nil && s.failPut {
		return errors.New("injected failed PUT response")
	}
	return err
}
func (s *trackedObjects) Delete(ctx context.Context, key string) error {
	s.deletes++
	if s.failDelete || key == s.failKey {
		return errors.New("injected storage outage")
	}
	return s.ObjectStore.Delete(ctx, key)
}

func (s *trackedObjects) Get(ctx context.Context, key string) (io.ReadCloser, error) {
	if s.failGet {
		return nil, errors.New("injected storage outage")
	}
	return s.ObjectStore.Get(ctx, key)
}

func TestRejectMalformedAttachmentUploads(t *testing.T) {
	temp := t.TempDir()
	t.Setenv("TMPDIR", temp)
	for _, test := range []struct {
		name, field, filename string
		parts                 int
		truncate              bool
	}{
		{"wrong field", "other", "file.txt", 1, false},
		{"no filename", "file", "", 1, false},
		{"multiple files", "file", "file.txt", 2, false},
		{"truncated body", "file", "file.txt", 1, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			var b bytes.Buffer
			writer := multipart.NewWriter(&b)
			for range test.parts {
				part, err := writer.CreateFormFile(test.field, test.filename)
				if err != nil {
					t.Fatal(err)
				}
				if _, err = part.Write([]byte("hello")); err != nil {
					t.Fatal(err)
				}
			}
			if err := writer.Close(); err != nil {
				t.Fatal(err)
			}
			body := b.Bytes()
			if test.truncate {
				body = body[:len(body)-10]
			}
			r := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(body))
			r.Header.Set("Content-Type", writer.FormDataContentType())
			w := httptest.NewRecorder()
			(&Attachments{}).upload(w, r, pgtype.UUID{}, pgtype.UUID{}, pgtype.UUID{})
			if w.Code != 400 {
				t.Fatalf("got %d: %s", w.Code, w.Body.String())
			}
		})
	}
	for _, contentType := range []string{"application/json", "multipart/form-data; boundary=missing"} {
		r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader("not multipart"))
		r.Header.Set("Content-Type", contentType)
		w := httptest.NewRecorder()
		(&Attachments{}).upload(w, r, pgtype.UUID{}, pgtype.UUID{}, pgtype.UUID{})
		if w.Code != 400 {
			t.Fatalf("got %d for %s", w.Code, contentType)
		}
	}
	files, err := os.ReadDir(temp)
	if err != nil || len(files) != 0 {
		t.Fatalf("upload buffers leaked: %v %v", files, err)
	}
}

func TestRejectUnsupportedDeclaredAttachmentType(t *testing.T) {
	for _, declared := range []string{"image/svg+xml", "application/json", "invalid content type"} {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		header := textproto.MIMEHeader{}
		header.Set("Content-Disposition", `form-data; name="file"; filename="file.txt"`)
		header.Set("Content-Type", declared)
		part, err := writer.CreatePart(header)
		if err != nil {
			t.Fatal(err)
		}
		// Go's sniffer classifies this SVG as text/plain; the declared type must still be rejected.
		if _, err = part.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`)); err != nil {
			t.Fatal(err)
		}
		if err = writer.Close(); err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(http.MethodPost, "/", &body)
		r.Header.Set("Content-Type", writer.FormDataContentType())
		w := httptest.NewRecorder()
		(&Attachments{}).upload(w, r, pgtype.UUID{}, pgtype.UUID{}, pgtype.UUID{})
		if w.Code != http.StatusUnsupportedMediaType {
			t.Fatalf("%s: got %d", declared, w.Code)
		}
	}
}

// Inject deletion failures while all other SQL still uses PostgreSQL.
type deleteFailureDB struct {
	beforeCreate func()
	db.TxStarter
	fail, failMark                              bool
	failInsert, failComplete, ambiguousComplete bool
	afterDelete                                 func()
}

func (d *deleteFailureDB) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	if d.fail && strings.Contains(sql, "DELETE FROM attachment") {
		return pgconn.CommandTag{}, errors.New("injected database delete failure")
	}
	if d.failMark && strings.Contains(sql, "UPDATE attachment SET delete_pending") {
		return pgconn.CommandTag{}, errors.New("injected marker failure")
	}
	tag, err := d.TxStarter.Exec(ctx, sql, args...)
	if err == nil && d.afterDelete != nil && strings.Contains(sql, "DELETE FROM attachment") {
		d.afterDelete()
	}
	return tag, err
}

// Simulate a lost response after PostgreSQL has applied the update.
type attachmentErrorRow struct{ row pgx.Row }

func (r attachmentErrorRow) Scan(dest ...any) error {
	if r.row != nil {
		if err := r.row.Scan(dest...); err != nil {
			return err
		}
	}
	return errors.New("injected attachment database failure")
}
func (d *deleteFailureDB) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	if d.beforeCreate != nil && strings.Contains(sql, "-- name: CreateAttachment") {
		d.beforeCreate()
	}
	if d.failInsert && strings.Contains(sql, "-- name: CreateAttachment") {
		return attachmentErrorRow{}
	}
	if strings.Contains(sql, "-- name: CompleteAttachmentUpload") {
		if d.failComplete {
			return attachmentErrorRow{}
		}
		if d.ambiguousComplete {
			return attachmentErrorRow{row: d.TxStarter.QueryRow(ctx, sql, args...)}
		}
	}
	return d.TxStarter.QueryRow(ctx, sql, args...)
}

// TestAttachmentMetadataWithoutUploader checks that a file whose uploader's account was deleted is
// still listed, without the uploader, and that the uploader is shown otherwise.
func TestAttachmentMetadataWithoutUploader(t *testing.T) {
	uploader := pgtype.UUID{Bytes: [16]byte{0x47, 0x5}, Valid: true}
	a := db.Attachment{ID: pgtype.UUID{Bytes: [16]byte{1}, Valid: true}, ProjectID: pgtype.UUID{Bytes: [16]byte{2}, Valid: true}, FileName: "notes.txt", UploadedBy: uploader}
	if got := metadata(a).UploadedBy; got == nil || *got != uploader.String() {
		t.Fatalf("uploaded_by = %v, want %s", got, uploader)
	}
	a.UploadedBy = pgtype.UUID{}
	body, err := json.Marshal(metadata(a))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(body), "uploaded_by") || !strings.Contains(string(body), `"file_name":"notes.txt"`) {
		t.Fatalf("metadata without uploader = %s, want the file without uploaded_by", body)
	}
}
