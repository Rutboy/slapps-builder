import { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutGrid, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConversationStore, DEFAULT_TITLE } from "../../store/conversation";
import {
  getNextVisibleCount,
  getVisibleListWindow,
} from "../../lib/utils/list-window";
import { useT } from "../../i18n";
import type { Conversation } from "../../types";
import { SessionItem } from "./session-list/SessionItem";
import { SessionGroup } from "./session-list/SessionGroup";

interface SessionListProps {
  onBlank: () => void;
  onSelect: (id: string) => void;
  onLaunch: (id: string) => void;
}

const SESSION_LIST_BATCH = 5;

export function SessionList({ onBlank, onSelect, onLaunch }: SessionListProps) {
  const t = useT();
  const conversations = useConversationStore((s) => s.conversations);
  const fork = useConversationStore((s) => s.forkConversation);
  const deleteConversation = useConversationStore((s) => s.deleteConversation);
  const renameConversation = useConversationStore((s) => s.renameConversation);
  const pinConversation = useConversationStore((s) => s.pinConversation);
  const unpinConversation = useConversationStore((s) => s.unpinConversation);
  const archiveConversation = useConversationStore(
    (s) => s.archiveConversation,
  );
  const unarchiveConversation = useConversationStore(
    (s) => s.unarchiveConversation,
  );
  const [query, setQuery] = useState("");

  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [normalOpen, setNormalOpen] = useState(true);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const isSearching = query.trim().length > 0;
  const [visibleSessionCount, setVisibleSessionCount] =
    useState(SESSION_LIST_BATCH);
  const [visiblePinnedCount, setVisiblePinnedCount] =
    useState(SESSION_LIST_BATCH);
  const [visibleNormalCount, setVisibleNormalCount] =
    useState(SESSION_LIST_BATCH);
  const [visibleArchivedCount, setVisibleArchivedCount] =
    useState(SESSION_LIST_BATCH);

  useEffect(() => {
    setVisibleSessionCount(SESSION_LIST_BATCH);
    setVisiblePinnedCount(SESSION_LIST_BATCH);
    setVisibleNormalCount(SESSION_LIST_BATCH);
    setVisibleArchivedCount(SESSION_LIST_BATCH);
  }, [query]);

  const matchesQuery = useCallback(
    (conv: Conversation) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      const title = (
        conv.title === DEFAULT_TITLE ? t.chat.newApp : conv.title
      ).toLowerCase();
      return title.includes(q);
    },
    [query, t.chat.newApp],
  );

  const sorted = useMemo(
    () =>
      Object.values(conversations)
        .filter(matchesQuery)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [conversations, matchesQuery],
  );

  const pinned = useMemo(
    () => sorted.filter((c) => c.pinned && !c.archived),
    [sorted],
  );
  const normal = useMemo(
    () => sorted.filter((c) => !c.pinned && !c.archived),
    [sorted],
  );
  const archived = useMemo(() => sorted.filter((c) => c.archived), [sorted]);

  const hasGroups = pinned.length > 0 || archived.length > 0;
  const sessionWindow = useMemo(
    () =>
      getVisibleListWindow(
        sorted,
        isSearching ? sorted.length : visibleSessionCount,
      ),
    [isSearching, sorted, visibleSessionCount],
  );
  const pinnedWindow = useMemo(
    () =>
      getVisibleListWindow(
        pinned,
        isSearching ? pinned.length : visiblePinnedCount,
      ),
    [isSearching, pinned, visiblePinnedCount],
  );
  const normalWindow = useMemo(
    () =>
      getVisibleListWindow(
        normal,
        isSearching ? normal.length : visibleNormalCount,
      ),
    [isSearching, normal, visibleNormalCount],
  );
  const archivedWindow = useMemo(
    () =>
      getVisibleListWindow(
        archived,
        isSearching ? archived.length : visibleArchivedCount,
      ),
    [archived, isSearching, visibleArchivedCount],
  );

  const displayTitle = useCallback(
    (conv: Conversation) =>
      conv.title === DEFAULT_TITLE ? t.chat.newApp : conv.title,
    [t.chat.newApp],
  );

  const renderItem = (conv: Conversation) => (
    <SessionItem
      key={conv.id}
      conv={conv}
      title={displayTitle(conv)}
      onSelect={onSelect}
      onLaunch={onLaunch}
      onRename={renameConversation}
      onDuplicate={() =>
        renameConversation(
          fork(conv.id),
          t.product.copyTitle.replace("{name}", displayTitle(conv)),
        )
      }
      pin={pinConversation}
      unpin={unpinConversation}
      archive={archiveConversation}
      unarchive={unarchiveConversation}
      onDelete={deleteConversation}
    />
  );

  const renderWindow = (
    items: Conversation[],
    hiddenCount: number,
    onMore: () => void,
  ) => (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(renderItem)}
      </div>
      {hiddenCount > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2 text-muted-foreground"
          onClick={onMore}
        >
          {t.sessions.loadMore}
        </Button>
      )}
    </>
  );

  return (
    <section
      id="app-library"
      aria-labelledby="library-heading"
      className="scroll-mt-3 border-t pt-6 sm:pt-7"
    >
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2
          id="library-heading"
          className="text-xl font-semibold tracking-tight"
        >
          {t.sessions.title}
        </h2>
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:justify-end">
          {Object.keys(conversations).length > 0 && (
            <div className="relative min-w-0 flex-1">
              <Search
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.sessions.searchPlaceholder}
                aria-label={t.sessions.searchPlaceholder}
                name="app-search"
                autoComplete="off"
                className="h-9 w-full pl-8 text-sm sm:w-48"
              />
            </div>
          )}
          <Button type="button" size="sm" variant="outline" onClick={onBlank}>
            <Plus aria-hidden="true" />
            {t.product.blank}
          </Button>
        </div>
      </header>
      <div className="space-y-3">
        {sorted.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-dashed px-4 py-5 text-sm text-muted-foreground sm:px-5">
            <LayoutGrid aria-hidden="true" className="size-5 shrink-0" />
            {isSearching ? t.sessions.emptySearch : t.product.emptyLibrary}
          </div>
        ) : hasGroups ? (
          <>
            <SessionGroup
              label={t.sessions.pinned}
              count={pinned.length}
              open={isSearching || pinnedOpen}
              onOpenChange={setPinnedOpen}
            >
              {renderWindow(
                pinnedWindow.visible,
                pinnedWindow.hiddenCount,
                () =>
                  setVisiblePinnedCount((count) =>
                    getNextVisibleCount(
                      count,
                      pinned.length,
                      SESSION_LIST_BATCH,
                    ),
                  ),
              )}
            </SessionGroup>
            <SessionGroup
              label={t.sessions.normal}
              count={normal.length}
              open={isSearching || normalOpen}
              onOpenChange={setNormalOpen}
            >
              {renderWindow(
                normalWindow.visible,
                normalWindow.hiddenCount,
                () =>
                  setVisibleNormalCount((count) =>
                    getNextVisibleCount(
                      count,
                      normal.length,
                      SESSION_LIST_BATCH,
                    ),
                  ),
              )}
            </SessionGroup>
            <SessionGroup
              label={t.sessions.archived}
              count={archived.length}
              open={isSearching || archivedOpen}
              onOpenChange={setArchivedOpen}
            >
              {renderWindow(
                archivedWindow.visible,
                archivedWindow.hiddenCount,
                () =>
                  setVisibleArchivedCount((count) =>
                    getNextVisibleCount(
                      count,
                      archived.length,
                      SESSION_LIST_BATCH,
                    ),
                  ),
              )}
            </SessionGroup>
          </>
        ) : (
          <>
            {renderWindow(
              sessionWindow.visible,
              sessionWindow.hiddenCount,
              () =>
                setVisibleSessionCount((count) =>
                  getNextVisibleCount(count, sorted.length, SESSION_LIST_BATCH),
                ),
            )}
          </>
        )}
      </div>
    </section>
  );
}
