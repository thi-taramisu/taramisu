package handlers

// Streaming of a question's steps (#518). A question can take a minute; with "Accept: text/event-stream" the panel
// sees each tool call as it starts and ends instead of waiting for the answer. The answer and the errors keep the
// fields of the JSON response, so a client reads them the same way in both modes.

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"reflect"
	"strings"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/thi-taramisu/taramisu/backend/internal/llm"
)

// streamDescription documents the stream in the operation's description.
const streamDescription = "With `Accept: text/event-stream` the response is a stream of server-sent events: " +
	"`step_started` and `step_finished` for each tool call, then `answer` with the fields of the JSON response, or " +
	"`error` with the status and detail an error response would have. A step names what it reads in plain words, " +
	"never a function, its arguments or its result. Clients ignore events and fields they do not know, so that " +
	"other events can follow. Comment lines keep the connection open while the model works."

// heartbeatInterval is the time between the comment lines that keep a stream open while the model works, well
// below NGINX's proxy_read_timeout (60s), which closes a connection that sends nothing for that long.
var heartbeatInterval = 15 * time.Second

// unknownToolLabel names a tool the model made up; the panel shows it like the read tools.
const unknownToolLabel = "project data"

// AssistantStepStarted is a tool call that starts.
type AssistantStepStarted struct {
	Step   int    `json:"step" minimum:"1" doc:"Number of the step in the question, from 1; step_finished names it again."`
	Label  string `json:"label" doc:"What the step reads, in plain words, such as \"item definitions\"."`
	Record string `json:"record,omitempty" doc:"Name of the record whose data the step reads, such as the item definition whose assets it lists, if the question or the open project or element named it before."`
}

// AssistantStepFinished is a tool call that ended.
type AssistantStepFinished struct {
	Step   int  `json:"step" minimum:"1"`
	Failed bool `json:"failed" doc:"True when the step read nothing, for example because a record was not found; the assistant goes on without it."`
}

// streamEvents are the events of the stream and their data, in the order of the OpenAPI document.
var streamEvents = []struct {
	name string
	data reflect.Type
}{
	{"answer", reflect.TypeFor[AssistantOutputBody]()},
	{"error", reflect.TypeFor[huma.ErrorModel]()},
	{"step_finished", reflect.TypeFor[AssistantStepFinished]()},
	{"step_started", reflect.TypeFor[AssistantStepStarted]()},
}

// askResponses documents both responses of a question: the JSON answer and the stream of events, as Huma's sse
// package describes a stream.
func askResponses(registry huma.Registry) map[string]*huma.Response {
	events := make([]*huma.Schema, 0, len(streamEvents))
	for _, event := range streamEvents {
		events = append(events, &huma.Schema{
			Title: "Event " + event.name,
			Type:  huma.TypeObject,
			Properties: map[string]*huma.Schema{
				"event": {Type: huma.TypeString, Description: "The event name.", Extensions: map[string]any{"const": event.name}},
				"data":  registry.Schema(event.data, true, event.name),
			},
			Required: []string{"event", "data"},
		})
	}
	return map[string]*huma.Response{"200": {
		Description: "The answer, or with Accept: text/event-stream the steps and then the answer or an error.",
		Content: map[string]*huma.MediaType{
			"application/json": {Schema: registry.Schema(reflect.TypeFor[AssistantOutputBody](), true, "")},
			"text/event-stream": {Schema: &huma.Schema{
				Title:       "Server-sent events",
				Description: "Each item is one event, serialized as text according to the SSE specification.",
				Type:        huma.TypeArray,
				Items:       &huma.Schema{OneOf: events},
			}},
		},
	}}
}

// wantsEventStream tells whether an Accept header asks for server-sent events.
func wantsEventStream(accept string) bool {
	for _, mediaRange := range strings.Split(accept, ",") {
		if mediaType, _, err := mime.ParseMediaType(strings.TrimSpace(mediaRange)); err == nil && mediaType == "text/event-stream" {
			return true
		}
	}
	return false
}

// jsonResponse writes the answer as Huma writes a response body: through its transformers, in the negotiated
// format. The handler writes it itself because the operation's response is a stream when the client asks for one.
// ctx is the request's context, for the log.
func (h *Assistant) jsonResponse(ctx context.Context, body AssistantOutputBody) *huma.StreamResponse {
	return &huma.StreamResponse{Body: func(hctx huma.Context) {
		contentType, err := h.api.Negotiate(hctx.Header("Accept"))
		if err != nil {
			contentType = "application/json"
		}
		transformed, err := h.api.Transform(hctx, "200", body)
		if err != nil {
			slog.ErrorContext(ctx, "assistant answer not transformed", "error", err)
			transformed = body
		}
		hctx.SetHeader("Content-Type", contentType)
		hctx.SetStatus(http.StatusOK)
		if err := h.api.Marshal(hctx.BodyWriter(), contentType, transformed); err != nil {
			slog.ErrorContext(ctx, "assistant answer not written", "error", err)
		}
	}}
}

// stream answers the question as server-sent events. ctx is the request's context: the question ends when the
// client goes away, because that context ends, and with it the model call or tool call that runs.
func (h *Assistant) stream(ctx context.Context, messages []llm.Message, tools map[string]assistantTool, names map[string]string) *huma.StreamResponse {
	return &huma.StreamResponse{Body: func(hctx huma.Context) {
		hctx.SetHeader("Content-Type", "text/event-stream")
		hctx.SetHeader("Cache-Control", "no-cache")
		// NGINX passes every event on at once instead of collecting the response in its buffer.
		hctx.SetHeader("X-Accel-Buffering", "no")
		hctx.SetStatus(http.StatusOK)
		events := newEventWriter(hctx.BodyWriter())

		request := ctx
		ctx, cancel := context.WithTimeout(request, questionTimeout)
		defer cancel()
		defer events.keepAlive(heartbeatInterval)() // stops before cancel, so nothing writes after the handler
		result, err := runToolLoop(ctx, h.client, h.model, messages, tools, &stepReporter{send: events.send, names: names})
		switch {
		case err != nil && request.Err() != nil:
			slog.InfoContext(ctx, "assistant question cancelled by the client")
		case err != nil:
			events.send("error", assistantError(err))
		default:
			events.send("answer", result.body())
		}
	}}
}

// eventWriter writes server-sent events and comment lines to a response, one at a time, and flushes each.
type eventWriter struct {
	mu    sync.Mutex
	w     io.Writer
	flush func()
}

func newEventWriter(w io.Writer) *eventWriter {
	flush := func() {}
	if rw, ok := w.(http.ResponseWriter); ok {
		controller := http.NewResponseController(rw)
		flush = func() { _ = controller.Flush() }
	}
	return &eventWriter{w: w, flush: flush}
}

// send writes one event. A client that went away is not an error here: its request context ends the question.
func (e *eventWriter) send(event string, data any) {
	encoded, err := json.Marshal(data) // one line, as an event's data line must be
	if err != nil {
		slog.Error("assistant event not encoded", "event", event, "error", err)
		return
	}
	e.write(fmt.Sprintf("event: %s\ndata: %s\n\n", event, encoded))
}

func (e *eventWriter) write(text string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if _, err := io.WriteString(e.w, text); err == nil {
		e.flush()
	}
}

// keepAlive writes a comment line every interval until the returned function is called, which waits for the last
// write to end.
func (e *eventWriter) keepAlive(interval time.Duration) func() {
	done := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				e.write(": the assistant is working\n\n")
			}
		}
	})
	return func() {
		close(done)
		wg.Wait()
	}
}

// stepReporter turns the tool calls of a question into step events. Its methods do nothing on a nil reporter, for
// a question answered as JSON.
type stepReporter struct {
	send func(event string, data any)
	// names are the names of the records the question has seen so far, by ID: the open project and element, and
	// the records in the results of earlier steps.
	names map[string]string
	steps int
}

// started reports a tool call that starts and returns its step number.
func (r *stepReporter) started(tools map[string]assistantTool, call llm.ToolCall) int {
	if r == nil {
		return 0
	}
	r.steps++
	event := AssistantStepStarted{Step: r.steps, Label: unknownToolLabel}
	if tool, ok := tools[call.Function.Name]; ok {
		event.Label = tool.label
		if tool.of != nil {
			if ids, err := idArguments(call.Function.Arguments, *tool.of); err == nil {
				event.Record = r.names[ids[0]]
			}
		}
	}
	r.send("step_started", event)
	return event.Step
}

// finished reports a tool call that ended, with the result it read; a nil result is a failed call.
func (r *stepReporter) finished(step int, result []byte) {
	if r == nil {
		return
	}
	if result != nil {
		learnNames(r.names, result)
	}
	r.send("step_finished", AssistantStepFinished{Step: step, Failed: result == nil})
}

// learnNames adds the name or title of every record in a route's JSON to names, by the record's ID.
func learnNames(names map[string]string, raw []byte) {
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return
	}
	var walk func(any)
	walk = func(node any) {
		switch node := node.(type) {
		case map[string]any:
			id, _ := node["id"].(string)
			name, _ := node["name"].(string)
			if title, ok := node["title"].(string); ok && name == "" {
				name = title
			}
			if id != "" && name != "" {
				names[id] = name
			}
			for _, child := range node {
				walk(child)
			}
		case []any:
			for _, child := range node {
				walk(child)
			}
		}
	}
	walk(value)
}
