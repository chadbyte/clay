# Projects and working directories

A Clay Studio project registers a directory on the server. File tools, shell commands, and agent edits affect that actual directory. A project title is a label, not a filesystem boundary.

## Select the correct root

Open **Start a project → Open an existing folder** to register a directory. For a Git repository, choose its root unless a subdirectory is intentional. Use **Clone a repository** to obtain a remote repository first, or **Create a new project** for an empty directory.

Before requesting edits:

1. Select the project.
2. Check its path in project information/settings.
3. Open Files and confirm recognizable content.
4. In Terminal, use `pwd` to confirm the shell's working directory.
5. Name the intended directory and file scope in the request.

For example: “Work in the current project directory and change only the documentation folder.” This is useful when several repositories have similar names.

## Configure projects together

Open **Project Settings** from the project header menu, or choose the **Project** scope in Settings. The sidebar lists your available projects together. Select a row to view its **General**, **Access**, and **Environment** sections on one page. Selecting a settings target keeps your current workspace open.

In **General**, use **Permissions for new chats** to choose your own default for this project. Turn on the question about future chats to see the [YOLO choice](/docs/permissions) again after selecting **Don't ask me again**. If Project Settings is unavailable, choose **My chat permissions** from the project menu.

Worktrees stay hidden until you use **Expand [project] worktrees** beside their parent. They appear one level below it. Selecting a worktree opens that exact directory's settings; collapsing the group leaves your selection intact. Search helps find projects and worktrees in longer lists; matching children still require expansion.

The Access section shows inherited parent access for a worktree and offers **Manage parent access**. Parent access covers all existing and future worktrees. An administrator who lacks private project access sees administrative metadata and any available ownership recovery controls, without the project's folder or environment values.

## Instructions and environment

Keep project guidance in a repository instruction file such as `AGENTS.md` or `CLAUDE.md`. Clay Studio also recognizes `.cursorrules`, `.github/copilot-instructions.md`, `COPILOT.md`, and `QWEN.md`; providers differ in which files they read directly.

For example, an `AGENTS.md` might say: “Run the existing unit tests before handing back a change. Keep generated files unchanged. Explain any check you could not run.” Add the real test command used by your project so another session can follow it.

Open the project header menu and choose **Project Settings → Environment** for process configuration. Keep secrets out of messages and committed files. A process already running may need restarting to read a changed environment; saving settings does not retroactively change its environment.

## Parallel tasks

Several sessions in one directory can edit the same files. A [split View](/docs/split-views) changes presentation, not isolation. For independent branches or conflicting changes, use [Git worktrees](/docs/worktree-sharing).

Check each worktree's path before running commands. Sharing project records does not make two worktree directories identical.

## Registration and access problems

The CLI supports:

```bash
npx clay-server --list
npx clay-server --add .
npx clay-server --remove /path/to/project
```

Removing an ordinary project unregisters it and keeps its repository directory. Worktrees have separate **Exclude worktree (keep files)** and **Delete worktree…** controls. Deletion keeps the local branch unless you select **Also delete the local branch** in the review; [review their different results](/docs/worktree-sharing#remove-carefully) before confirming.

Parent projects and their worktrees each have an independent icon. Use **Set Icon** in the selected entry's menu or change it in **Project Settings**. Worktree icon choices are saved across refreshes and restarts.

If opening fails, check that the directory still exists, the daemon's OS account can access it, and your Clay Studio account has permission. Reopening a browser tab cannot restore files deleted outside Clay Studio.

See [Project sharing](/docs/project-sharing) for workspace access and [Troubleshooting](/docs/troubleshooting) for discovery and connection failures.
