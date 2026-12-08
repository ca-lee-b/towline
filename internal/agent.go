package towline

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"

	"github.com/ca-lee-b/towline/internal/adapters"
)

type object = map[string]any

type command = adapters.Command

type commandReply struct {
	ID     string  `json:"id"`
	Result *any    `json:"result,omitempty"`
	Error  *string `json:"error,omitempty"`
}

func successReply(id string, result any) commandReply {
	// A present result may encode as JSON null.
	return commandReply{ID: id, Result: &result}
}

func errorReply(id, message string) commandReply {
	return commandReply{ID: id, Error: &message}
}

type commandOutcome struct {
	digest [sha256.Size]byte
	reply  commandReply
}

type request struct {
	command
	reply chan commandReply
}
type session struct {
	pipes    *adapters.IO
	adapter  adapters.Adapter
	outcomes map[string]commandOutcome
}

// The session records the outcome before attempting reply delivery.
func (s *session) execute(c command) commandReply {
	var digest [sha256.Size]byte
	mutating := c.Op == "send" || c.Op == "steer" || c.Op == "interrupt" || c.Op == "respond" || c.Op == "set_model_settings"
	if mutating {
		payload, err := json.Marshal(c)
		if err != nil {
			return errorReply(c.ID, err.Error())
		}
		digest = sha256.Sum256(payload)
		if previous, ok := s.outcomes[c.ID]; ok {
			if previous.digest != digest {
				return errorReply(c.ID, "command ID reused with different payload")
			}
			return previous.reply
		}
	}
	if c.Op == "capabilities" {
		return successReply(c.ID, object{"operations": s.adapter.Operations()})
	}
	result, err := s.adapter.Handle(c)
	reply := successReply(c.ID, result)
	if err != nil {
		reply = errorReply(c.ID, err.Error())
	}
	if mutating {
		if s.outcomes == nil {
			s.outcomes = make(map[string]commandOutcome)
		}
		s.outcomes[c.ID] = commandOutcome{digest, reply}
	}
	return reply
}

func (s *session) run(commands <-chan request) error {
	if err := s.adapter.Initialize(); err != nil {
		return err
	}

	for {
		select {
		case <-s.pipes.Context.Done():
			return s.pipes.Context.Err()
		case in := <-s.pipes.Frames:
			if err := s.adapter.Event(in); err != nil {
				return err
			}
		case req := <-commands:
			req.reply <- s.execute(req.command)
			if err := s.pipes.Err(); err != nil {
				return err
			}
		}
	}
}

// reads JSON messages from agent stdout and passes them to the session
func readAgent(ctx context.Context, r io.Reader, out chan<- adapters.Frame) {
	dec := json.NewDecoder(r)
	for {
		var raw json.RawMessage
		err := dec.Decode(&raw)
		select {
		case out <- adapters.Frame{Raw: raw, Err: err}:
		case <-ctx.Done():
			return
		}
		if err != nil {
			return
		}
	}
}
