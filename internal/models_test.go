package towline

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"

	"github.com/ca-lee-b/towline/internal/adapters"
)

func TestModelSettingsUpdatesAndRetries(t *testing.T) {
	frames := make(chan adapters.Frame, 1)
	pipes := &adapters.IO{
		Context:     context.Background(),
		Stdin:       json.NewEncoder(&claudeModelCatalog{frames: frames}),
		Frames:      frames,
		AppendEvent: func(json.RawMessage) error { return nil },
	}
	a, _, err := adapters.New("claude", pipes)
	if err != nil {
		t.Fatal(err)
	}
	s := session{pipes: pipes, adapter: a}
	set := func(id, model, effort string) commandReply {
		c := command{ID: id, Op: "set_model_settings"}
		if model != "" {
			c.Model = json.RawMessage(model)
		}
		if effort != "" {
			c.Effort = json.RawMessage(effort)
		}
		return s.execute(c)
	}
	want := func(reply commandReply, expected string) {
		t.Helper()
		raw, err := json.Marshal(reply.Result)
		if reply.Error != nil {
			t.Fatal(*reply.Error)
		}
		if err != nil || string(raw) != expected {
			t.Fatalf("got %s, error %v, want %s", raw, err, expected)
		}
	}
	// Updating settings during a turn must only fetch the catalog.
	if reply := s.execute(command{ID: "send", Op: "send", Text: "hello"}); reply.Error != nil {
		t.Fatal(*reply.Error)
	}
	want(set("1", `"sonnet"`, `"high"`), `{"model":"sonnet","effort":"high"}`)
	if reply := set("2", "null", ""); reply.Error == nil {
		t.Fatal("accepted an unsupported combination")
	}
	want(s.execute(command{Op: "get_model_settings"}), `{"model":"sonnet","effort":"high"}`)
	want(set("3", "", "null"), `{"model":"sonnet","effort":null}`)
	want(set("4", "null", ""), `{"model":null,"effort":null}`)
	want(set("1", `"sonnet"`, `"high"`), `{"model":"sonnet","effort":"high"}`)
	want(s.execute(command{Op: "get_model_settings"}), `{"model":null,"effort":null}`)
}

type claudeModelCatalog struct {
	frames chan<- adapters.Frame
	writes int
}

func (c *claudeModelCatalog) Write(p []byte) (int, error) {
	var frame struct {
		Type      string
		RequestID string `json:"request_id"`
		Request   struct{ Subtype string }
	}
	if err := json.Unmarshal(p, &frame); err != nil {
		return 0, err
	}
	c.writes++
	if c.writes == 1 && frame.Type == "user" {
		return len(p), nil
	}
	if c.writes != 2 || frame.Type != "control_request" || frame.Request.Subtype != "initialize" {
		return 0, fmt.Errorf("unexpected Claude frame %s", p)
	}
	raw := fmt.Sprintf(`{"type":"control_response","response":{"request_id":%q,"subtype":"success","response":{"models":[{"value":"default","supportedEffortLevels":["medium"]},{"value":"sonnet","supportedEffortLevels":["high"]}]}}}`, frame.RequestID)
	c.frames <- adapters.Frame{Raw: json.RawMessage(raw)}
	return len(p), nil
}
