import { memo, useEffect, useRef, useState } from "react";
import {
  Archive,
  Check,
  Copy,
  Download,
  Ellipsis,
  LayoutGrid,
  Pencil,
  Pin,
  Play,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { requestConfirmation } from "@/lib/confirmation";
import { formatDeleteConfirmation } from "@/lib/utils/delete-confirmation";
import { staticProjectError } from "@/lib/static-profile";
import { useResolvedLocale, useT } from "../../../i18n";
import { DEFAULT_TITLE } from "../../../store/conversation";
import type { Conversation } from "../../../types";
import { downloadProjectAsZip } from "../../code-viewer/ProjectSourceDownload";

interface SessionItemProps {
  conv: Conversation;
  title: string;
  onSelect: (id: string) => void;
  onLaunch: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDuplicate: () => void;
  pin: (id: string) => void;
  unpin: (id: string) => void;
  archive: (id: string) => void;
  unarchive: (id: string) => void;
  onDelete: (id: string) => void;
}

export const SessionItem = memo(function SessionItem({
  conv,
  title,
  onSelect,
  onLaunch,
  onRename,
  onDuplicate,
  pin,
  unpin,
  archive,
  unarchive,
  onDelete,
}: SessionItemProps) {
  const t = useT();
  const locale = useResolvedLocale();
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [exportError, setExportError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const editing = editingTitle !== null;
  const runnable = !staticProjectError(conv.files);
  const date = new Date(conv.updatedAt);
  const validDate = !Number.isNaN(date.getTime());

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const finishEdit = (save: boolean) => {
    const next = editingTitle?.trim();
    if (save && next) onRename(conv.id, next);
    setEditingTitle(null);
    requestAnimationFrame(() => menuRef.current?.focus());
  };

  const confirmDelete = async () => {
    if (
      await requestConfirmation({
        title: t.sessions.delete,
        message: formatDeleteConfirmation(t.sessions.deleteConfirm, title),
        confirmLabel: t.sessions.delete,
        cancelLabel: t.sessions.cancelEdit,
        destructive: true,
      })
    )
      onDelete(conv.id);
  };

  async function exportSource() {
    setExportError(false);
    setExporting(true);
    try {
      await downloadProjectAsZip(conv.files, conv.assets);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  return (
    <article
      data-project-id={conv.id}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3.5 sm:p-4"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
          <LayoutGrid size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3
            className="line-clamp-2 break-words text-sm font-semibold"
            title={title}
          >
            {title}
          </h3>
          {validDate && (
            <time
              className="block truncate text-xs leading-5 text-muted-foreground"
              dateTime={date.toISOString()}
            >
              {t.product.updated.replace(
                "{date}",
                new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
                  date,
                ),
              )}
            </time>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuRef}
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t.sessions.actionsMenu}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() =>
                setEditingTitle(conv.title === DEFAULT_TITLE ? "" : title)
              }
            >
              <Pencil aria-hidden="true" />
              {t.sessions.rename}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={exporting || !Object.keys(conv.files).length}
              onSelect={() => void exportSource()}
            >
              <Download aria-hidden="true" />
              {t.projectDownload.source}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onDuplicate}>
              <Copy aria-hidden="true" />
              {t.product.duplicate}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => (conv.pinned ? unpin : pin)(conv.id)}
            >
              <Pin aria-hidden="true" />
              {conv.pinned ? t.sessions.unpin : t.sessions.pin}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => (conv.archived ? unarchive : archive)(conv.id)}
            >
              <Archive aria-hidden="true" />
              {conv.archived ? t.sessions.unarchive : t.sessions.archive}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => void confirmDelete()}
            >
              <Trash2 aria-hidden="true" />
              {t.sessions.delete}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {editing ? (
        <form
          className="flex min-w-0 items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            finishEdit(true);
          }}
        >
          <Input
            ref={inputRef}
            name={`app-title-${conv.id}`}
            aria-label={t.sessions.rename}
            autoComplete="off"
            value={editingTitle}
            onChange={(event) => setEditingTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") finishEdit(false);
            }}
          />
          <Button
            type="submit"
            size="icon-sm"
            variant="ghost"
            aria-label={t.sessions.confirmEdit}
          >
            <Check aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t.sessions.cancelEdit}
            onClick={() => finishEdit(false)}
          >
            <X aria-hidden="true" />
          </Button>
        </form>
      ) : (
        <div className="mt-auto flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            disabled={!runnable}
            onClick={() => onLaunch(conv.id)}
          >
            <Play aria-hidden="true" className="size-3.5" />
            {t.product.run}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="max-sm:min-h-11"
            onClick={() => onSelect(conv.id)}
          >
            {t.product.edit}
          </Button>
        </div>
      )}
      {!runnable && (
        <p className="text-xs text-muted-foreground">{t.product.openCode}</p>
      )}
      {exportError && (
        <p role="alert" className="text-sm text-destructive">
          {t.projectDownload.downloadFailed}
        </p>
      )}
    </article>
  );
});
