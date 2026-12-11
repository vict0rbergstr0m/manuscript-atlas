/** Edit, add and remove forms for threads, facts and objects. */
import type { Editing } from "../../lib/editing";
import type { Fact, StoryObject, Thread } from "../../lib/schema/story";
import { textFields } from "../editing/fields";
import { Added, before, ManageRecord, Mine, Suggestions } from "../editing/parts";
import { RecordForm, type Field, type Part } from "../editing/record-form";

export type StoryEditing = Editing & { scenes: { value: string; label: string }[] };

const statuses = [{ value: "open", label: "Open" }, { value: "paid-off", label: "Paid off" }, { value: "abandoned", label: "Abandoned" }];
const select = (editing: StoryEditing, record: string, name: string, label: string, value: string,
  options: { value: string; label: string }[]): Field => ({ type: "select", name, label, value, options, ...before(editing, record, name) });

export function Marks({ editing, record }: { editing: Editing; record: string }) {
  const suggested = editing.editor && Object.values(editing.records[record]?.fields ?? {}).some(({ conflict }) => conflict);
  return (
    <>
      <Added editing={editing} record={record} /><Mine editing={editing} record={record} />
      {suggested && <> <span className="mine">AI suggests a change</span></>}
    </>
  );
}

function threadFields(editing: StoryEditing, record: string, thread?: Thread): Field[] {
  const none = (label: string) => [{ value: "", label }, ...editing.scenes];
  return [
    ...textFields(editing, record, [["title", "Title", "text", thread?.title], ["setup", "What is set up", "area", thread?.setup]]),
    select(editing, record, "openedSceneId", "Set up in", thread?.openedSceneId ?? "", none("Choose a scene")),
    select(editing, record, "status", "Status", thread?.status ?? "open", statuses),
    select(editing, record, "closedSceneId", "Paid off in", thread?.closedSceneId ?? "", none("Not paid off")),
    ...textFields(editing, record, [["payoff", "How it pays off", "area", thread?.payoff]]),
  ];
}

export function ThreadTools({ editing, thread }: { editing: StoryEditing; thread: Thread }) {
  const record = `thread:${thread.id}`;
  if (!editing.editor) return null;
  return (
    <>
      <Suggestions editing={editing} record={record} title={thread.title} />
      <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit" fields={threadFields(editing, record, thread)} />
      <ManageRecord editing={editing} record={record} name={thread.title} list="/story#threads" />
    </>
  );
}

export function FactTools({ editing, fact }: { editing: StoryEditing; fact: Fact }) {
  const record = `fact:${fact.id}`;
  if (!editing.editor) return null;
  const parts: Part[] = [
    { name: "sceneId", label: "Learns it in", options: [{ value: "", label: "Knew from the start" }, ...editing.scenes] },
    { name: "how", label: "How" },
  ];
  const known = new Set(fact.knows.map(({ characterId }) => characterId));
  return (
    <>
      <Suggestions editing={editing} record={record} title={fact.fact} />
      <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit" fields={[
        ...textFields(editing, record, [["fact", "Fact", "area", fact.fact]]),
        select(editing, record, "readerSceneId", "Reader learns it in", fact.readerSceneId ?? "",
          [{ value: "", label: "The reader is never told" }, ...editing.scenes]),
        ...fact.knows.map((entry): Field => ({
          type: "parts", name: `knows.${entry.characterId}`, label: editing.names.characters[entry.characterId] ?? entry.characterId,
          value: { sceneId: entry.sceneId ?? "", how: entry.how ?? "" }, parts, ...before(editing, record, `knows.${entry.characterId}`),
        })),
      ]} newItem={{ prefix: "knows", label: "Someone else knows", pick: "Character", parts,
        scenes: editing.options(editing.names.characters).filter(({ value }) => !known.has(value)) }} />
      <ManageRecord editing={editing} record={record} name="this fact" list="/story#knowledge" />
    </>
  );
}

export function ObjectTools({ editing, object }: { editing: StoryEditing; object: StoryObject }) {
  const record = `object:${object.id}`;
  if (!editing.editor) return null;
  const parts: Part[] = [
    { name: "holderId", label: "Held by", options: editing.options(editing.names.characters, "Nobody named") },
    { name: "state", label: "State or whereabouts" },
  ];
  const used = new Set(object.events.map(({ sceneId }) => sceneId));
  return (
    <>
      <Suggestions editing={editing} record={record} title={object.name} />
      <RecordForm editor={editing.editor} target={{ key: record }} summary="Edit" fields={[
        ...textFields(editing, record, [["name", "Name", "text", object.name], ["description", "Description", "area", object.description]]),
        ...object.events.map((event): Field => ({
          type: "parts", name: `events.${event.sceneId}`, label: editing.names.scenes[event.sceneId] ?? event.sceneId,
          value: { holderId: event.holderId ?? "", state: event.state ?? "" }, parts, ...before(editing, record, `events.${event.sceneId}`),
        })),
      ]} newItem={{ prefix: "events", label: "It turns up again", parts, scenes: editing.scenes.filter(({ value }) => !used.has(value)) }} />
      <ManageRecord editing={editing} record={record} name={object.name} list="/story#objects" />
    </>
  );
}

export function AddThread({ editing }: { editing: StoryEditing }) {
  return editing.editor ? (
    <div className="add-record">
      <RecordForm editor={editing.editor} target={{ add: "thread" }} summary="Add a setup" submit="Add setup" fields={threadFields(editing, "")} />
    </div>
  ) : null;
}

export function AddFact({ editing }: { editing: StoryEditing }) {
  return editing.editor ? (
    <div className="add-record">
      <RecordForm editor={editing.editor} target={{ add: "fact" }} summary="Add a fact" submit="Add fact" fields={[
        ...textFields(editing, "", [["fact", "Fact", "area", ""]]),
        select(editing, "", "readerSceneId", "Reader learns it in", "", [{ value: "", label: "The reader is never told" }, ...editing.scenes]),
      ]} />
      <p className="muted small">Add who knows it with Edit, once it is listed.</p>
    </div>
  ) : null;
}

export function AddObject({ editing }: { editing: StoryEditing }) {
  return editing.editor ? (
    <div className="add-record">
      <RecordForm editor={editing.editor} target={{ add: "object" }} summary="Add an object" submit="Add object"
        fields={textFields(editing, "", [["name", "Name", "text", ""], ["description", "Description", "area", ""]])} />
    </div>
  ) : null;
}
