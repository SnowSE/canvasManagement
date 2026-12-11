"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { useItemSyncStatus } from "../../calendar/day/useItemSyncStatus";
import { useModuleNamesQuery } from "@/features/local/modules/localCourseModuleHooks";
import { useEachKind } from "../../itemKinds";
import { useCourseContext } from "../../context/courseContext";
import Modal, { ModalControl, useModal } from "@/components/Modal";
import { showErrorToast } from "@/app/MyToaster";
import { ofItsCourse, sendEach, settled, types, updateEach } from "./rules";
import { FilterArea } from "./FilterArea";
import { CourseHands, keyOf, ModuleItemRef, useModuleList, useModuleSelection } from "./moduleSelection";
import { ReviewDialog } from "./ReviewDialog";

const BarButton = (props: { onClick: () => void; children: ReactNode }) => (
  <button className="unstyled btn-outline" {...props} />
);
const menuButton = "unstyled font-bold text-left py-1 px-2 rounded border";
const normal = `${menuButton} bg-blue-900/50 hover:bg-blue-900 text-blue-50 border-blue-800/70`;
const danger = `${menuButton} bg-rose-900/30 hover:bg-rose-950 text-rose-50 border-rose-900/40`;

/**
 * Above the module list: what is shown (see FilterArea), select everything
 * shown, and the right-click menu for the checked items.
 */
export function BulkBar() {
  const selection = useModuleSelection();
  // each item's own right-click actions, as its kind does them
  const { courses } = selection;
  const addOrUpdate = (ref: ModuleItemRef) => ofItsCourse(courses, ref).send[ref.type](ref);
  const removeUnpublished = (ref: ModuleItemRef) => ofItsCourse(courses, ref).remove[ref.type](ref);
  const statusOf = (r: ModuleItemRef) => ofItsCourse(courses, r).statusOf(r.type, r.item, r.moduleName);
  const counted = settled(selection.listed, courses, selection.reportedModules);
  const review = useModal();
  const [reviewing, setReviewing] = useState<ModuleItemRef[]>([]);
  const [progress, setProgress] = useState<string>();

  const { visible } = selection;
  // a course on its way out of the list (the term view being left) has no say: its items are unchecked as it goes
  const selected = selection.selected.filter((r) => Object.hasOwn(courses, r.courseName));
  const unpublished = selected.filter((r) => statusOf(r).unpublished);
  const names = (refs: ModuleItemRef[]) => refs.map((r) => r.item.name).join(", ");
  const visibleChecked = visible.filter(selection.isSelected).length;

  // one item at a time; the ones that fail stay checked, to try again
  // nor is an item whose changes are held for later (see heldUntil): it is sent from its own page, or once its day has come
  const problemOf = (r: ModuleItemRef) => statusOf(r).problem ?? (statusOf(r).held && `held until ${statusOf(r).held}`);
  const run = async (doing: string, refs: ModuleItemRef[], action: (r: ModuleItemRef) => Promise<unknown>, each = updateEach<ModuleItemRef>) => {
    const show = (done: number) => setProgress(`${doing} ${done + 1} of ${refs.length}…`);
    show(0);
    const failed = await each(refs, action, (done) => done < refs.length && show(done));
    setProgress(undefined);
    const done = new Set(refs.filter((r) => !failed.includes(r)).map(keyOf));
    selection.set(selected.filter((r) => !done.has(keyOf(r))));
    if (failed.length > 0) showErrorToast(`Couldn't finish ${doing.toLowerCase()} ${names(failed)}`);
  };

  // the right-click menu of a checked item, for every checked item; no
  // publishing, and only unpublished items can be removed
  const menu: ModalControl = {
    isOpen: !!selection.menuAt,
    position: selection.menuAt,
    openModal: (at) => selection.openMenu(at),
    closeModal: selection.closeMenu,
  };

  return (
    <div className="flex flex-wrap items-center gap-2 mb-2 text-sm">
      {/* the total line selects what is shown; once all of it is, the same button unselects it */}
      <FilterArea
        counted={counted}
        action={
          visible.length > 0 && (
            <button className="unstyled btn-outline !py-0 !px-2 text-xs ms-2" onClick={selection.toggleVisible}>
              {visibleChecked === visible.length ? "Unselect all" : "Select all"}
            </button>
          )
        }
      />
      {/* the select-all box sits with what it selects: the count of checked items */}
      {progress ? (
        <span className="text-slate-300">{progress}</span>
      ) : (
        selected.length > 0 && (
          <>
            <span className="text-slate-300">{selected.length} selected (right-click one)</span>
            <BarButton onClick={() => selection.set([])}>Clear</BarButton>
          </>
        )
      )}
      <Modal modalControl={menu} backgroundCoverColor="bg-black/30">
        {({ closeModal }) => (
          <div className="p-2 flex flex-col gap-2">
            <div className="text-center p-1 text-slate-200">{selected.length} selected</div>
            <button
              className={normal}
              onClick={() => {
                closeModal();
                setReviewing(selected);
                review.openModal();
              }}
            >
              Review and add/update {selected.length} in Canvas…
            </button>
            {unpublished.length > 0 && (
              <button
                className={danger}
                onClick={() => {
                  closeModal();
                  if (
                    window.confirm(
                      `Remove ${unpublished.length} unpublished from Canvas? Students can't see them, and their files stay.\n\n${names(unpublished)}`,
                    )
                  )
                    run("Removing", unpublished, removeUnpublished);
                }}
              >
                Remove {unpublished.length} unpublished from Canvas
              </button>
            )}
          </div>
        )}
      </Modal>
      <ReviewDialog
        control={review}
        items={reviewing}
        statusOf={statusOf}
        selectedCount={selected.length}
        // an item with a problem (see ItemSyncStatus.problem) is left out, and stays checked
        onSend={() => run("Adding/updating", selected, addOrUpdate, (refs, send, onProgress) => sendEach(refs, problemOf, send, onProgress))}
      />
    </div>
  );
}

/**
 * A course's part of the list: placed inside the course's providers, it hands
 * the list what the bar needs to act on that course's items (see CourseHands).
 */
export function CourseInList() {
  const { courseName } = useCourseContext();
  const { join } = useModuleList();
  const send = useEachKind((kind) => kind.useSendToCanvas());
  const remove = useEachKind((kind) => kind.useRemoveUnpublished());
  const { statusOf, ready } = useItemSyncStatus();
  const { data: moduleNames } = useModuleNamesQuery();
  const hands = useRef<CourseHands>(undefined);
  useEffect(() => {
    hands.current = { send, remove, statusOf, ready, moduleNames };
  });
  // told again only when what the bar shows may differ: the statuses change with ready and the queries behind them
  useEffect(() => {
    join(courseName, {
      send: Object.fromEntries(types.map(({ type }) => [type, (r: ModuleItemRef) => hands.current!.send[type](r)])) as CourseHands["send"],
      remove: Object.fromEntries(types.map(({ type }) => [type, (r: ModuleItemRef) => hands.current!.remove[type](r)])) as CourseHands["remove"],
      statusOf: (...args) => hands.current!.statusOf(...args),
      ready,
      moduleNames,
    });
    return () => join(courseName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [join, courseName, ready, moduleNames.join("\n")]);
  return null;
}
