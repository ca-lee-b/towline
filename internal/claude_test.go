package towline

import (
	"bytes"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/ca-lee-b/towline/internal/adapters"
)

// A retry after reconnect must not write a second prompt or permission decision.
func TestClaudeTurnAndPermissionRetry(t *testing.T) {
	j, err := openJournal(filepath.Join(t.TempDir(), "events.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	defer j.file.Close()
	var writes bytes.Buffer
	pipes := &adapters.IO{Stdin: json.NewEncoder(&writes), AppendEvent: j.append}
	a, _, err := adapters.New("claude", pipes)
	if err != nil {
		t.Fatal(err)
	}
	s := session{pipes: pipes, adapter: a}
	twice := func(c command) any {
		t.Helper()
		writes.Reset()
		first := s.execute(c)
		if first.Error != nil || writes.Len() == 0 {
			t.Fatalf("%s: %+v", c.Op, first)
		}
		writes.Reset()
		if r := s.execute(c); r.Error != nil || writes.Len() != 0 {
			t.Fatalf("%s retry: %+v", c.Op, r)
		}
		return *first.Result
	}
	result := twice(command{ID: "send", Op: "send", Text: "hello"}).(map[string]any)
	thread, turn := result["threadId"], result["turnId"]
	if thread == "" || turn == "" || thread == nil || turn == nil {
		t.Fatalf("missing session IDs: %v", result)
	}
	if r := s.execute(command{ID: "shutdown", Op: "prepare_shutdown"}); r.Error == nil || *r.Error != "busy" {
		t.Fatalf("shutdown: %+v", r)
	}
	emit := func(raw string) {
		t.Helper()
		if err := a.Event(adapters.Frame{Raw: json.RawMessage(raw)}); err != nil {
			t.Fatal(err)
		}
	}
	emit(`{"type":"control_request","request_id":"tool","request":{"subtype":"can_use_tool"}}`)
	twice(command{ID: "deny", Op: "respond", RequestID: json.RawMessage(`"tool"`), Result: json.RawMessage(`{"behavior":"deny","message":"skip"}`)})
	emit(`{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}`)
	emit(`{"type":"result","subtype":"success","result":"done"}`)
	if r := s.execute(command{ID: "shutdown", Op: "prepare_shutdown"}); r.Error != nil || *r.Result != "ready_to_stop" {
		t.Fatalf("shutdown after result: %+v", r)
	}
	for i, kind := range []string{"control_request", "assistant", "result"} {
		raw, err := j.read(i + 1)
		if err != nil {
			t.Fatal(err)
		}
		var rec struct {
			Event struct {
				Agent, ThreadID, TurnID string
				Message                 struct{ Type string }
			}
		}
		if json.Unmarshal(raw, &rec) != nil || rec.Event.Agent != "claude" || rec.Event.Message.Type != kind || rec.Event.ThreadID != thread || rec.Event.TurnID != turn {
			t.Fatalf("record %d: %s", i+1, raw)
		}
	}
}
