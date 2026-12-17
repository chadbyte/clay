# Stop and recovery

Use **Stop** when the active task must pause. Stop interrupts intended execution; it does not undo files, shell processes, messages, or external requests that have already taken effect.

## Stop deliberately

1. Confirm the session or Worker you intend to stop.
2. Choose its Stop/interrupt control.
3. Wait for the status update.
4. Read the final activity and any pending queue.
5. Inspect the affected files or external destination.

Closing Browser, Files, or a split pane changes presentation and is not the same as stopping an agent. Provider-native background tasks can have their own Stop control; check its exact target.

## Recover a stuck session

If new messages only join the queue, use the power button in the connected session’s header. It works even when the composer shows **Send**. Check the action in the confirmation dialog.

- **Disconnect and stop** pauses the session and Worker queues, requests cancellation and disconnects their current queries from Clay Studio. You can use it even if ordinary Stop has stalled. Claude Code, Codex, Muse Code, Kiro CLI, OpenCode, Kimi, Grok, Copilot, Qwen and Junie support this option. For Codex, cancellation targets the current turn and leaves the shared server running.
- **Force stop all work** asks each dedicated runtime to terminate and reports whether it exited. Antigravity supports this operation. If your Workers use a mix of both options, choose **Disconnect and stop**. Clay Studio still requests termination for dedicated runtimes that support it.
- **Stop session** requests interruption and pauses the session queue when a query is starting or the stronger actions are unavailable. It also requests interruption of linked Workers.

Choose **Cancel** to leave work running. If a new turn starts or the Worker list changes while the dialog is open, Clay Studio refuses the old confirmation. Check the current task and open the power button again.

After stopping, check the transcript for each outcome. If Codex rejects cancellation, the transcript reports the refusal even when Clay Studio has disconnected the query. A timeout leaves the outcome unknown. A disconnected query can still be running at the provider. Even a confirmed runtime exit leaves detached commands and external requests unconfirmed. Check their results before repeating any action.

If Clay Studio cannot save the queue pause, it still requests cancellation and blocks delivery in memory. Check storage before restarting. If the server cannot write any files, the pause may be lost on restart. Review the pending messages before choosing **Resume queue**.

The pane stays open and conversation history is preserved. **Close pane** is a separate presentation action and does not stop execution. A delivery interrupted before acknowledgement is retained as failed rather than automatically replayed.

### Codex conversations held by tool recovery

When a Split Worker finishes, the Driver may briefly show **Tool recovery is waiting for this conversation’s runtime to become safely available**. Clay Studio waits for Codex to release the previous conversation before passing on the result. Other conversations can keep working. Wait for the Driver to continue automatically, or choose **Stop** to cancel the wait.

The same wait can happen when you send a message to a resumed Codex conversation. If that conversation left background terminals running, Clay Studio stops them and reports which commands it ended. Terminals belonging to other conversations keep running.

If you see **Tool recovery could not verify that this conversation is safe to resume**, Clay Studio kept your message without sending it to Codex. Review the retained messages and send the ones you still need once the conversation is available.

Inspect the transcript and affected files before continuing. Review pending messages, then choose **Resume queue** when they are still appropriate. Send a new message if there is no pending queue to resume.

## Resume an interrupted task

Before resuming, establish what happened:

- Did the last command finish, fail, or remain running?
- Were files saved?
- Is an external action's outcome known?
- Are pending messages still appropriate?
- Has the provider or target changed?

Then send a bounded continuation, such as: “Inspect the working tree and the last command result. Continue only the unfinished checks. Do not repeat publication.”

A paused queue displays **Resume queue**. Read its items before resuming. Reloading should not be treated as an instruction to replay stopped work.

When a Claude Code hook deferred a tool invocation, resuming the conversation does not automatically replay that invocation. Inspect the unfinished action and request it again deliberately if it is still appropriate.

## Recover after disconnection or restart

Reconnect to the same server, account, project, and session. Wait for history and queue state to reload. An unseen acknowledgement can leave a completed action that your browser did not display.

For scheduled work, inspect the occurrence/run record. Queued jobs and interrupted jobs have different recovery paths. Check an uncertain external action before retrying; it may have completed even though the local connection failed.

### Kiro and ACP request tracking limits

If Kiro CLI or an ACP provider reaches a request tracking safety limit, Clay Studio stops the query or closes the affected provider connection. Other sessions sharing that connection can also be interrupted. Old requests are refused rather than replayed to make room. Inspect unfinished work and any external effects before deliberately continuing.

These protections do not confirm that a provider's commands or external effects have stopped. Ordinary Stop requests interruption; force termination remains unavailable for Kiro CLI and the generic ACP integrations.

## Resolve uncertainty

For a file edit, inspect the file and diff. For Git publication, check the actual remote commit or PR. For email, inspect the send result and destination mailbox where available. For a browser action, inspect the page, not just the accepted input.

If you cannot prove whether an action happened, keep the outcome explicit and avoid an automatic duplicate. Supply the concrete uncertainty when asking the agent to continue.

See [Drafts and queue](/docs/drafts-and-queue), [Worker lifecycle](/docs/worker-lifecycle), [Automation overlap](/docs/automation-overlap), and [Troubleshooting](/docs/troubleshooting).
