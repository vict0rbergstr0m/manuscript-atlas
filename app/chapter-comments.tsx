"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const preference = "atlas-comments";

type State = {
  comments: string[];
  shown: boolean;
  /** Notes folded away in the side column. */
  folded: Set<number>;
  /** Notes opened in the text, on narrow screens. */
  opened: Set<number>;
  press: (index: number) => void;
};
const Comments = createContext<State | null>(null);

function toggled(set: Set<number>, index: number) {
  const next = new Set(set);
  if (!next.delete(index)) next.add(index);
  return next;
}

/** The small numbered mark where a comment was written. */
export function CommentMarker({ index }: { index: number }) {
  const state = useContext(Comments);
  if (!state?.shown) return null;
  const open = state.opened.has(index);
  return (
    <>
      <button type="button" className="comment-marker" id={`comment-mark-${index}`} aria-label={`Your comment ${index + 1}`}
        aria-expanded={open} onClick={() => state.press(index)}>{index + 1}</button>
      {open && <span className="comment-inline" role="note">{state.comments[index]}</span>}
    </>
  );
}

/** Lays the chapter text out with the author's comments beside it, each level with its marker. */
export function CommentedProse({ comments, summary, children }: { comments: string[]; summary: string; children: ReactNode }) {
  const [shown, setShown] = useState(true);
  const [folded, setFolded] = useState(new Set<number>());
  const [opened, setOpened] = useState(new Set<number>());
  const column = useRef<HTMLOListElement>(null);
  const text = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      setShown(localStorage.getItem(preference) !== "hidden");
    } catch {
      // Without storage the choice lasts until the page is left.
    }
  }, []);

  useLayoutEffect(() => {
    const list = column.current;
    if (!list) return;
    function place() {
      let bottom = 0;
      const top = list!.getBoundingClientRect().top;
      for (const note of list!.children as HTMLCollectionOf<HTMLElement>) {
        const marker = document.getElementById(`comment-mark-${note.dataset.index}`);
        const wanted = marker ? marker.getBoundingClientRect().top - top : bottom;
        const at = Math.max(wanted, bottom);
        note.style.top = `${at}px`;
        bottom = at + note.offsetHeight + 6;
      }
      list!.style.minHeight = `${bottom}px`;
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(text.current!);
    return () => observer.disconnect();
  }, [shown, folded, opened]);

  function show(next: boolean) {
    setShown(next);
    try {
      localStorage.setItem(preference, next ? "shown" : "hidden");
    } catch {
      // As above.
    }
  }

  // Wide screens have the side column; narrow ones open the note in the text.
  function press(index: number) {
    const note = document.getElementById(`comment-${index}`);
    if (note?.offsetParent) {
      if (folded.has(index)) setFolded(toggled(folded, index));
      note.focus();
    } else setOpened(toggled(opened, index));
  }

  if (!comments.length) return children;
  return (
    <Comments.Provider value={{ comments, shown, folded, opened, press }}>
      <div className="comment-bar">
        <p className="muted small">{summary}</p>
        <button type="button" className="manuscript-secondary" aria-pressed={shown} onClick={() => show(!shown)}>
          {shown ? "Hide comments" : "Show comments"}
        </button>
      </div>
      <div className="commented">
        <div className={shown ? "commented-grid" : undefined}>
          <div ref={text} className="commented-text">{children}</div>
          {shown && (
            <ol ref={column} className="comment-column" aria-label="Your comments">
              {comments.map((comment, index) => {
                const fold = folded.has(index);
                return (
                  <li key={index} data-index={index} id={`comment-${index}`} tabIndex={-1}>
                    <button type="button" aria-expanded={!fold} onClick={() => setFolded(toggled(folded, index))}>
                      <b>{index + 1}</b> {fold ? comment.split("\n")[0] : "Comment"}
                    </button>
                    {!fold && <p>{comment}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </Comments.Provider>
  );
}
