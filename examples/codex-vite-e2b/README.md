# Codex workspace on E2B

From this directory, with Go 1.23+ and Node 22.12+ installed:

```sh
npm ci
npm run dev
```

To connect automatically, create a `.env` file in this directory with your keys before starting Vite:

```dotenv
E2B_API_KEY=
OPENAI_API_KEY=
```

Open the local Vite URL. The setup form asks only for missing or blank keys. Use an OpenAI key with Codex model access. The dev server builds Towline for Linux, creates a sandbox, installs Codex, and opens an empty Git workspace.

Press Enter to send or Shift+Enter for a newline. Follow-up prompts share the same Codex thread. Choose a model before sending, stop an active turn, or open Changes for the cumulative Git diff after a turn completes.

## Try recovery

Ask Codex to create a file, then close the tab while it works. Leave Vite running and reopen the same URL in the same browser profile. Towline replays the conversation and activity from its journal. The page refreshes the diff and follows any turn still in progress.

The browser saves a random workspace ID in local storage. Opening another tab transfers control to it. Restarting Vite loses the connection to the sandbox.

**Closing the tab leaves the sandbox running.** It expires 20 minutes after creation, even if you reconnect. Choose **End workspace** to stop it sooner and discard its files.

This example runs through the local Vite dev server. The E2B key stays on the local side. Codex authenticates inside the disposable sandbox, where it can run commands without approval.
