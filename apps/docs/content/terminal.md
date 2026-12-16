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

## Find an existing Claude Code conversation

When a project loads, Clay Studio looks for Claude Code conversations started in that project directory. A large first prompt, such as one with a pasted image, can appear in the session list. The first complete user record must fit within the first 32 MiB of the transcript for automatic import. If Clay Studio reaches that limit or encounters an incomplete transcript, it leaves the original file and any existing session in place.

## Common problems

If a command is unavailable, check installation and the shell's environment. A provider CLI available in one interactive shell may be absent from the daemon's environment.

If a browser cannot open the development URL, confirm the server process is still running, its listening host/port, and whether localhost refers to the Clay Studio server or your viewing device.

Avoid entering secrets in an agent transcript; use the appropriate login or settings flow. Terminal commands can still have real filesystem and network effects.

See [Provider authentication](/docs/provider-auth), [Browser](/docs/browser), and [Server settings](/docs/server-settings).
