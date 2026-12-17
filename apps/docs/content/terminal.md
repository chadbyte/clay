# Terminal

Terminal opens a shell on the machine running Clay Studio. Use it for project commands, development servers, provider login, and direct inspection. Its current directory and OS identity determine what commands can affect.

## Open a shell

1. Select the intended project.
2. Open **Terminal** from the tool palette.
3. Check the project name in the pane header.
4. Confirm the current directory with `pwd`.
5. Run a harmless inspection command such as `git status --short`.

The header names the owning project and Terminal. Terminal tab names appear separately. Opening a terminal does not create a new agent conversation or a separate Git worktree.

Commands run on the server, not on your browser device. A phone's Terminal pane can therefore control the server shell.

[![Sample project terminal showing pwd and ls commands with their actual output.](/images/manual/terminal-check.webp)](/images/manual/terminal-check.webp)

*The header identifies the owning project. Here pwd confirms the disposable project directory, and ls lists its sample files. The returned prompt is ready for the next command.*

When Clay Studio imports a Claude Code conversation, it looks for saved titles in the opening records and the last 256 KiB of the transcript. A custom title takes priority over a generated title. If neither is found, Clay Studio looks for the first prompt or slash command and its arguments within the first 32 MiB, skipping setup notices. If there is no usable title, look for **Imported CLI session**.

## Run and stop commands

Type a command and press Enter. Read the output for a result or error. A returned prompt means the foreground command ended; it does not by itself mean success. In a POSIX shell, run `echo $?` immediately afterward to inspect its exit status: zero normally indicates success. A long-running development server remains a running process; closing the pane presentation is not proof that it stopped.

Use the shell's interrupt mechanism, normally **Ctrl+C**, for a foreground command when appropriate. Then verify whether it exited. Separate background processes can require their own process-specific shutdown.

On touch devices, the terminal toolbar supplies **Tab**, **Ctrl**, **Esc**, arrow keys, **Alt**, and common shell characters. Ctrl and Alt act as modifier toggles for the next intended key interaction. Be careful when switching focus between the shell and composer.

## Layout and appearance

Terminal initially opens as an overlay. Choose Dock to reserve workspace beside sessions; Expand uses more space. Its content retains a dark palette across themes and layout changes.

Open **Settings → Personal → Appearance** for terminal typography. Font size accepts whole numbers from 9 to 32 px and applies to existing and new terminals. Saving a font preference changes presentation, not shell behavior or runtime configuration.

## Find conversations started outside Clay Studio

Open the project where you started the CLI, send a prompt in that directory and look in the session list. Keep the project open while the CLI saves the conversation. Clay Studio checks again when you reconnect. A new conversation appears without switching your current session or attaching to the running terminal.

Imported conversations are private by default. On account servers without OS user mapping, check [Imported session visibility](/docs/session-privacy-sharing#choose-who-sees-imported-terminal-conversations) before importing sensitive history. The project owner can choose to share newly imported conversations according to the project default.

Live discovery is available in a personal project on a single-account server. If accounts are enabled, the sole administrator must own and open the project. Shared installations, mapped OS accounts and private Mates do not scan the server’s home directory for new conversations while you work.

- **Claude Code** watches the project’s transcript directory and checks periodically if it was unavailable when you connected. **Codex** looks for CLI transcripts from the last 30 days and can also use its running app server.
- **Antigravity CLI**, **Grok Build**, **Junie CLI**, **Kimi Code**, **Kiro CLI**, **OpenCode** and **Qwen Code** can use recognised local session files or indexes when the corresponding CLI is installed. SQLite indexes require a Node.js runtime with the built-in SQLite module.
- **GitHub Copilot CLI** needs a connection to Clay Studio that supports listing and resuming or loading sessions. Grok Build, Junie CLI, Kimi Code, Kiro CLI, OpenCode and Qwen Code can also use this connection.
- **Muse Code** checks the workspace session list after its runtime has been initialised in the project.

Most checks run about every 15 seconds. Muse Code checks about once a minute. A provider may only supply a title or a short preview. The list does not mirror live terminal output. Finish any active turn in the CLI before continuing the conversation in Clay Studio. If your provider cannot resume it, continue in the original CLI.

If a conversation is missing, check the working directory, including the specific worktree. Discovery skips records it cannot match to this project. Incomplete files, older storage formats and large histories can fall outside the scan limits. Removing an imported conversation from Clay Studio leaves its original CLI record alone.

### Claude Code at project startup

When a project loads, Clay Studio looks for Claude Code conversations started in that project directory. If you use `CLAUDE_CONFIG_DIR`, start Clay Studio with the same setting so it can find your transcripts after a restart. A large first prompt, such as one with a pasted image, can appear in the session list. The first complete user record must fit within the first 32 MiB of the transcript for automatic import. If Clay Studio reaches that limit or encounters an incomplete transcript, it leaves the original file and any existing session in place.

## Common problems

If a command is unavailable, check installation and the shell's environment. A provider CLI available in one interactive shell may be absent from the daemon's environment.

If a browser cannot open the development URL, confirm the server process is still running, its listening host/port, and whether localhost refers to the Clay Studio server or your viewing device.

Avoid entering secrets in an agent transcript; use the appropriate login or settings flow. Terminal commands can still have real filesystem and network effects.

See [Provider authentication](/docs/provider-auth), [Browser](/docs/browser), and [Server settings](/docs/server-settings).
