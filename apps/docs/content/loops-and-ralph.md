# Goals and Ralph

Use **Goal** in a project chat when you can describe the result and want the Driver to keep working across turns. For example, ask it to fix an export bug and check that an empty file exports correctly and the existing export tests still pass.

## Set a goal

1. Choose **Goal** beside the composer in a project Driver chat. Clay copies the unsent text into **Objective**. Your message and attachments stay in the composer.
2. Describe what should change and any boundaries. Enter up to ten distinct **Completion checks**, one per line. Give each check an observable result.
3. Set the maximum number of automatic **Continuations** and elapsed **Minutes**. The defaults are 10 continuations and 60 minutes. The first turn is separate from the continuation count.
4. Choose **Review goal** to save the draft without asking a model. Check the objective, checks and limits. Choose **Edit** to revise the brief or **Discard** to remove it.
5. Choose **Start goal** when the chat is idle. Goal uses the chat's current [permissions](/docs/permissions). Check them before starting, particularly if Skip Permissions is already on.

For help, choose **Draft with Driver** before review. Look for **Goal draft** in the chat. While **Drafting goal** appears beside the composer, answer in chat. The review card keeps the limits you entered. Choose **Edit** to change them. If the Driver finishes without a brief, choose **Write goal** to continue from your original objective, checks and limits or **Discard** to leave drafting. After you choose **Start goal**, **Goal started** marks the approved objective in the chat.

Goal replaces the composer Loop interview. If you see an old brief labelled **Start Loop**, that action enables Skip Permissions. Choose **Edit** and then **Review goal** to convert it first.

## Follow progress

Expand the status beside the composer to see the objective, limits and the Driver's evidence for each check. A completed Goal means the Driver reported every check as met. Clay checks the report for missing entries. It does not independently run the tests or verify the claims.

- **Pause** prevents another automatic turn. Current work may still finish and the clock keeps running. You can use the chat while the Goal is paused. When the chat is idle, choose **Resume** for a fresh assessment.
- If the Driver repeatedly reports unchanged evidence or omits assessments, review the work before resuming. After a restart, check for unfinished work before continuing a paused Goal.
- **Stop** ends the run. Inspect any commands already in progress and changes already made. Start a new Goal if more work is needed.

## Prepare Ralph

Ask the assistant to set up a Ralph loop for a bounded coding task. It prepares `.claude/PROMPT.md` for the work and `.claude/JUDGE.md` for evaluating the result. Read both before unattended execution.

Describe allowed files, excluded work, acceptance criteria, checks, limits, and what to do when input is missing. The judge should examine the resulting files and check output. Repeating an attempt alone does not establish that it succeeded.

## Schedule or migrate work

For current timed execution, use [Project Scheduled Tasks](/docs/scheduled-tasks). Its form requires a Driver and Split Worker.

Older scheduled Ralph tasks can retain their own prompt/judge files, models, recurrence, and history. If migrating one, inspect those settings and pause the old schedule before starting an equivalent new one, so both do not run unintentionally.

## Inspect an interrupted run

Read the current files, completed checks, and any running commands before continuing. Pausing a schedule affects future starts; stopping the active session affects current execution. [Stop and recovery](/docs/stop-recovery) gives the recovery sequence.
