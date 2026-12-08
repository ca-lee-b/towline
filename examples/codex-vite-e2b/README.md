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

Open the local Vite URL. The setup form asks only for missing or blank keys. Use an OpenAI key with Codex model access. The dev server builds Towline for Linux, creates a sandbox, installs Codex, and opens an empty Git workspace. Each browser connection owns its sandbox. Closing the tab ends the session and discards its files. The sandbox also expires after 20 minutes.

Press Enter to send or Shift+Enter for a newline. Follow-up prompts share the same Codex thread. Choose a model before sending, stop an active turn, or open Changes for the cumulative Git diff after a turn completes.

This example runs through the local Vite dev server. The E2B key stays on the local side. Codex authenticates inside the disposable sandbox, where it can run commands without approval.
