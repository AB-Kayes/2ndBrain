"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FolderSync,
  FolderUp,
  Info,
  Loader2,
  Plus,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  commitObsidianSync,
  ingestTextNote,
  ingestUploadFiles,
  previewObsidianSync,
  type ConflictResolution,
  type NoteDetail,
  type SyncCommitResponse,
  type SyncPreviewResponse,
  type UploadIngestResult,
} from "@/lib/api";

interface IngestTabsProps {
  onComplete?: (createdNote?: NoteDetail) => void;
  defaultTab?: "upload" | "obsidian" | "paste";
}

export function IngestTabs({ onComplete, defaultTab = "upload" }: IngestTabsProps) {
  // Upload tab state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadFolder, setUploadFolder] = useState("uploads");
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<UploadIngestResult | null>(null);

  // Obsidian local path sync state
  const [obsidianPath, setObsidianPath] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<SyncPreviewResponse | null>(null);
  const [conflictMap, setConflictMap] = useState<Record<string, ConflictResolution>>({});
  const [defaultStrategy, setDefaultStrategy] = useState<ConflictResolution>("keep_managed");
  const [syncConfirmed, setSyncConfirmed] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<SyncCommitResponse | null>(null);

  // Paste text state
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteFolder, setPasteFolder] = useState("notes");
  const [pasteTags, setPasteTags] = useState("");
  const [pasteContent, setPasteContent] = useState("");
  const [creatingPaste, setCreatingPaste] = useState(false);

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList) return;
    const arr = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase();
      return lower.endsWith(".md") || lower.endsWith(".pdf") || lower.endsWith(".txt");
    });
    setSelectedFiles(arr);
    setUploadResult(null);
    if (arr.length === 0 && fileList.length > 0) {
      toast.warning("No supported .md, .pdf, or .txt files were selected.");
    }
  };

  const handleUploadSubmit = async () => {
    if (selectedFiles.length === 0) return;
    setUploading(true);
    try {
      const res = await ingestUploadFiles(selectedFiles, uploadFolder || "uploads");
      setUploadResult(res);
      toast.success(
        `Imported ${res.imported_count} note${res.imported_count === 1 ? "" : "s"} (${res.skipped_count} skipped).`
      );
      setSelectedFiles([]);
      onComplete?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handlePreviewObsidian = async () => {
    if (!obsidianPath.trim()) return;
    setPreviewing(true);
    setCommitResult(null);
    setSyncConfirmed(false);
    try {
      const res = await previewObsidianSync(obsidianPath.trim());
      setPreview(res);
      const nextConflicts: Record<string, ConflictResolution> = {};
      for (const item of res.items) {
        if (item.action === "conflict") {
          nextConflicts[item.relative_path] = defaultStrategy;
        }
      }
      setConflictMap(nextConflicts);
    } catch (err) {
      setPreview(null);
      toast.error(err instanceof Error ? err.message : "Failed to preview Obsidian vault");
    } finally {
      setPreviewing(false);
    }
  };

  const handleCommitObsidian = async () => {
    if (!preview || !syncConfirmed) return;
    setCommitting(true);
    try {
      const res = await commitObsidianSync({
        preview_token: preview.preview_token,
        confirmed: true,
        conflict_resolutions: conflictMap,
        default_conflict_strategy: defaultStrategy,
      });
      setCommitResult(res);
      setPreview(null);
      toast.success(`Synced Obsidian vault "${res.vault_name}" safely into managed workspace.`);
      onComplete?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setCommitting(false);
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteTitle.trim() || !pasteContent.trim()) return;
    setCreatingPaste(true);
    try {
      const tags = pasteTags
        .split(",")
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);
      const note = await ingestTextNote({
        title: pasteTitle.trim(),
        content: pasteContent,
        folder: pasteFolder.trim() || "notes",
        tags,
      });
      toast.success(`Saved & indexed "${note.title}".`);
      setPasteTitle("");
      setPasteContent("");
      setPasteTags("");
      onComplete?.(note);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create note");
    } finally {
      setCreatingPaste(false);
    }
  };

  const conflictItems = preview?.items.filter((i) => i.action === "conflict") ?? [];

  return (
    <Tabs defaultValue={defaultTab} className="w-full">
      <TabsList className="grid w-full grid-cols-3">
        <TabsTrigger value="upload" className="gap-1.5 text-xs">
          <Upload className="h-3.5 w-3.5" />
          Upload Files / Folder
        </TabsTrigger>
        <TabsTrigger value="obsidian" className="gap-1.5 text-xs">
          <FolderSync className="h-3.5 w-3.5" />
          Local Obsidian Path
        </TabsTrigger>
        <TabsTrigger value="paste" className="gap-1.5 text-xs">
          <FileText className="h-3.5 w-3.5" />
          Paste / New Note
        </TabsTrigger>
      </TabsList>

      {/* TAB 1: Browser File & Folder Upload */}
      <TabsContent value="upload" className="mt-4 space-y-4">
        <Alert>
          <Info className="h-4 w-4" />
          <AlertTitle className="text-xs font-semibold">
            Supported formats: .md, .txt, and text-selectable .pdf
          </AlertTitle>
          <AlertDescription className="text-xs text-muted-foreground">
            Files are copied safely into your managed workspace (<code>data/vault/</code>).
            PDF extraction uses <code>pypdf</code> for embedded selectable text; scanned
            image-only PDFs without a text layer will be flagged with a non-OCR warning.
          </AlertDescription>
        </Alert>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="upload-folder" className="text-xs">
              Target Vault Folder
            </Label>
            <Input
              id="upload-folder"
              value={uploadFolder}
              onChange={(e) => setUploadFolder(e.target.value)}
              placeholder="uploads"
              className="mt-1 h-8 text-xs font-mono"
            />
          </div>
          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".md,.pdf,.txt"
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files)}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              {...({ webkitdirectory: "", directory: "" } as any)}
              className="hidden"
              onChange={(e) => handleFilesSelected(e.target.files)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              Select Files
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => folderInputRef.current?.click()}
            >
              <FolderUp className="h-3.5 w-3.5" />
              Select Folder
            </Button>
          </div>
        </div>

        {selectedFiles.length > 0 && (
          <div className="rounded-md border border-border bg-surface/60 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                {selectedFiles.length} file{selectedFiles.length === 1 ? "" : "s"} queued
              </span>
              <button
                type="button"
                onClick={() => setSelectedFiles([])}
                className="text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            </div>
            <ul className="themed-scroll mt-2 max-h-36 space-y-1 overflow-y-auto font-mono text-[11px] text-muted-foreground">
              {selectedFiles.slice(0, 50).map((f, idx) => (
                <li key={`${f.name}-${idx}`} className="truncate">
                  {(f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name}
                </li>
              ))}
              {selectedFiles.length > 50 && (
                <li>…and {selectedFiles.length - 50} more files</li>
              )}
            </ul>
            <Button
              type="button"
              size="sm"
              className="mt-3 w-full"
              disabled={uploading}
              onClick={handleUploadSubmit}
            >
              {uploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importing & Indexing…
                </>
              ) : (
                <>Import & Index {selectedFiles.length} File(s)</>
              )}
            </Button>
          </div>
        )}

        {uploadResult && (
          <div className="space-y-2 rounded-md border border-border bg-surface p-3 text-xs">
            <div className="flex items-center gap-2 font-medium text-success">
              <CheckCircle2 className="h-4 w-4" />
              Imported {uploadResult.imported_count} · Skipped {uploadResult.skipped_count}
            </div>
            {uploadResult.imported.some((item) => item.warnings.length > 0) && (
              <div className="rounded border border-warning/40 bg-warning/10 p-2 text-warning">
                <div className="font-semibold">Parsing Warnings:</div>
                <ul className="mt-1 list-disc pl-4">
                  {uploadResult.imported
                    .filter((item) => item.warnings.length > 0)
                    .map((item) => (
                      <li key={item.id}>
                        <span className="font-mono">{item.relative_path}:</span>{" "}
                        {item.warnings.join("; ")}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </TabsContent>

      {/* TAB 2: Server-Side Local Obsidian Path Sync (3-Hash Preview & Conflict Matrix) */}
      <TabsContent value="obsidian" className="mt-4 space-y-4">
        <Alert>
          <FolderSync className="h-4 w-4" />
          <AlertTitle className="text-xs font-semibold">
            Non-destructive 3-Hash Obsidian Sync
          </AlertTitle>
          <AlertDescription className="text-xs text-muted-foreground">
            Your original Obsidian vault is <strong>never modified</strong>. Paths must sit
            inside <code>ALLOWED_OBSIDIAN_ROOTS</code> configured in <code>.env</code>.
            Symlinks and Windows NTFS junctions are blocked.
          </AlertDescription>
        </Alert>

        <div className="flex gap-2">
          <Input
            value={obsidianPath}
            onChange={(e) => setObsidianPath(e.target.value)}
            placeholder="e.g. D:\Obsidian\MyVault"
            className="h-9 flex-1 font-mono text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={previewing || !obsidianPath.trim()}
            onClick={handlePreviewObsidian}
          >
            {previewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              "Preview Sync"
            )}
          </Button>
        </div>

        {preview && (
          <div className="space-y-3 rounded-md border border-border bg-surface/60 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-foreground">
                  Vault: {preview.vault_name}
                </span>
                <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                  {preview.items.length} scanned
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(preview.counts)
                  .filter(([, count]) => count > 0)
                  .map(([action, count]) => (
                    <Badge
                      key={action}
                      variant={
                        action === "conflict"
                          ? "warning"
                          : action === "new" || action === "update"
                            ? "info"
                            : "outline"
                      }
                      className="font-mono text-[10px]"
                    >
                      {action}: {count}
                    </Badge>
                  ))}
              </div>
            </div>

            {conflictItems.length > 0 && (
              <div className="space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-warning">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {conflictItems.length} Bidirectional Conflict
                    {conflictItems.length === 1 ? "" : "s"} Detected
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">Default:</span>
                    <Select
                      value={defaultStrategy}
                      onValueChange={(v) => {
                        const strategy = v as ConflictResolution;
                        setDefaultStrategy(strategy);
                        const next: Record<string, ConflictResolution> = {};
                        for (const c of conflictItems) next[c.relative_path] = strategy;
                        setConflictMap(next);
                      }}
                    >
                      <SelectTrigger className="h-7 w-40 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="keep_managed">Keep Managed Copy</SelectItem>
                        <SelectItem value="overwrite_with_source">
                          Overwrite from Obsidian
                        </SelectItem>
                        <SelectItem value="keep_both">Keep Both (Create Copy)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="themed-scroll max-h-40 space-y-1.5 overflow-y-auto">
                  {conflictItems.map((item) => (
                    <div
                      key={item.relative_path}
                      className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-1.5"
                    >
                      <span className="truncate font-mono text-[11px]">
                        {item.relative_path}
                      </span>
                      <Select
                        value={conflictMap[item.relative_path] ?? defaultStrategy}
                        onValueChange={(v) =>
                          setConflictMap((prev) => ({
                            ...prev,
                            [item.relative_path]: v as ConflictResolution,
                          }))
                        }
                      >
                        <SelectTrigger className="h-7 w-44 shrink-0 text-[11px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="keep_managed">Keep Managed</SelectItem>
                          <SelectItem value="overwrite_with_source">
                            Overwrite w/ Source
                          </SelectItem>
                          <SelectItem value="keep_both">Keep Both</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-2 pt-1">
              <Checkbox
                checked={syncConfirmed}
                onCheckedChange={(checked) => setSyncConfirmed(Boolean(checked))}
              />
              <span className="text-xs leading-snug text-muted-foreground">
                I reviewed the preview above and confirm syncing into my managed workspace copy.
              </span>
            </label>

            <Button
              type="button"
              size="sm"
              className="w-full"
              disabled={!syncConfirmed || committing}
              onClick={handleCommitObsidian}
            >
              {committing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Applying Safe Sync & Indexing…
                </>
              ) : (
                "Confirm & Apply Sync"
              )}
            </Button>
          </div>
        )}

        {commitResult && (
          <div className="rounded-md border border-success/30 bg-success/5 p-3 text-xs">
            <div className="font-semibold text-success">
              Sync Complete: {commitResult.vault_name}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10.5px] text-muted-foreground">
              {Object.entries(commitResult.summary)
                .filter(([, count]) => count > 0)
                .map(([k, v]) => (
                  <span key={k} className="rounded border border-border bg-background px-1.5 py-0.5">
                    {k}: {v}
                  </span>
                ))}
            </div>
          </div>
        )}
      </TabsContent>

      {/* TAB 3: Paste Text / New Note */}
      <TabsContent value="paste" className="mt-4">
        <form onSubmit={handlePasteSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Label htmlFor="paste-title" className="text-xs">
                Title
              </Label>
              <Input
                id="paste-title"
                required
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="e.g. Distributed Consensus Notes"
                className="mt-1 h-8 text-xs"
              />
            </div>
            <div>
              <Label htmlFor="paste-folder" className="text-xs">
                Folder
              </Label>
              <Input
                id="paste-folder"
                value={pasteFolder}
                onChange={(e) => setPasteFolder(e.target.value)}
                placeholder="notes"
                className="mt-1 h-8 font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="paste-tags" className="text-xs">
              Tags (comma-separated)
            </Label>
            <Input
              id="paste-tags"
              value={pasteTags}
              onChange={(e) => setPasteTags(e.target.value)}
              placeholder="architecture, databases, rag"
              className="mt-1 h-8 text-xs"
            />
          </div>

          <div>
            <Label htmlFor="paste-body" className="text-xs">
              Markdown Content
            </Label>
            <Textarea
              id="paste-body"
              required
              rows={8}
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder="# Heading&#10;&#10;Write or paste Markdown here. Supports #tags and [[Wikilinks]]."
              className="mt-1 font-mono text-xs"
            />
          </div>

          <Button type="submit" size="sm" className="w-full" disabled={creatingPaste}>
            {creatingPaste ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving & Indexing…
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" />
                Save & Index Note
              </>
            )}
          </Button>
        </form>
      </TabsContent>
    </Tabs>
  );
}

export function IngestDialog({
  trigger,
  onComplete,
  defaultTab = "upload",
}: {
  trigger: ReactNode;
  onComplete?: (createdNote?: NoteDetail) => void;
  defaultTab?: "upload" | "obsidian" | "paste";
}) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import or Create Knowledge Notes</DialogTitle>
          <DialogDescription>
            Upload Markdown/PDF/TXT files or folders, safely sync an allowlisted local Obsidian
            vault, or write a new Markdown note.
          </DialogDescription>
        </DialogHeader>
        <IngestTabs
          defaultTab={defaultTab}
          onComplete={(note) => {
            onComplete?.(note);
            if (note) setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
