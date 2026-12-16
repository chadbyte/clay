# Files

Files displays content from the active project or worktree. Open **File browser** in the tool palette to inspect files, review agent edits, and preview supported formats. Confirm the project and path before interpreting a result.

## Open and inspect

1. Select the intended project or worktree.
2. Open **File browser**.
3. Navigate the directory tree and select a file.
4. Choose **Preview**, **Source**, or **History** in its pane.
5. Expand or dock the pane when you need more room.

Preview renders supported Markdown, HTML, SVG, diagrams, and PDFs. Open a PDF up to 5 MB to read it in Files, then use **Previous page** and **Next page** to move through it. Each page opens at the top, and the counter updates when the page is ready. Use **Download PDF** if the file exceeds the preview limit, requires a password, or cannot be rendered. Choose **Refresh** to load an updated PDF from the project.

Source shows underlying text with line numbers where applicable. Large text files can fall back to plain text for performance. Binary files do not become editable source.

A linked path in a response can open the corresponding file. Check its full path, especially when several worktrees contain the same filename.

[![README file in Preview mode showing rendered headings and text.](/images/manual/files-preview.webp)](/images/manual/files-preview.webp)

*Preview renders the sample README for reading.*

[![The same README in Source mode with Markdown syntax and line numbers.](/images/manual/files-source.webp)](/images/manual/files-source.webp)

*Source displays the same file as text with line numbers. These tabs change the view; the repository pane is not a general-purpose editor.*

## Upload files or a folder

In **File browser**, use the upload arrow in the header to add files to the project root. To upload into a folder, hover over its row and select the upload arrow, or right-click the folder. Check the destination at the top of the menu before choosing **Upload files** or **Upload folder**.

Choose files from your device. Folder uploads include the selected folder name and its subfolders. Empty folders are omitted. If your browser does not support folder selection, choose individual files instead.

Each file can be up to 50 MiB. Clay Studio skips existing names and excludes hidden project management folders such as `.git` and `.clay`, dependency and build folders, and symbolic links in the destination. You can upload a regular file named `BUILD` even though Clay Studio skips build folders. **Stop** ends the batch after the current file. Files already uploaded stay in the project. If the transfer is interrupted, check the destination before trying again.

## Make an edit

The repository file pane is a viewer; Source is not a general code editor. To change a repository file, ask the project agent for a bounded edit or use your normal editor on the server's working directory.

For example: “Change only the welcome heading in this file, then show me the diff. Do not commit.” Keep the pane open to inspect the result. Markdown presentation can follow edits and display their progress.

For documents in a Mate's Knowledge workbench, use its separate **Edit fullscreen → Save** workflow. The Knowledge editor does not imply every repository file has the same control.

After any edit, read the current file and Git diff. Another session or external process can change the same path.

## Follow or pin

Select the chain-link icon (**Pin this file**) in the header to retain a reference while navigating elsewhere. **Follow file selection** returns to tracking selection. Pinning does not lock the file against edits.

For example, pin a requirements document while opening implementation files in another following pane.

## Copy, export, and present

Use the toolbar icons to refresh, download, copy, or present slides. Select the arrow leaving a square (**Export PDF**) to export a PDF. Use **Slide heading level** beside the presentation icon to choose how Markdown is split into slides.

The overlapping squares copy the source text. The overlapping squares with a plus copy the rendered content with formatting.

In a saved View, select **Present slides** to expand the Files pane into a slide deck. Clay Studio suggests a heading level from the document. You can choose another level from H1 to H3 when the document has headings at that level. Content before the first matching heading opens as a cover slide. A document with no H1, H2, or H3 headings has no slides.

Use **Previous slide** and **Next slide**, or the arrow keys when the slide has focus. The counter shows your position in the deck. Select **Exit slides** or press **Esc** to return to the Files pane with its previous display mode and layout.

Self-contained HTML previews are isolated. Do not assume relative local assets or application network requests work as they do in a running website; use [Browser](/docs/browser) for that.

## History and failures

History combines available recorded edits and Git information. Older previews may be unavailable even when the recorded source remains readable. If content is stale, Refresh and confirm the worktree. For denied paths, check access and scope.

See [File history and Git](/docs/file-history-git) and [Mate Knowledge documents](/docs/knowledge-documents).
