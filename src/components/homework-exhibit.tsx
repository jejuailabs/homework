"use client";

import {useEffect, useRef, useState} from "react";
import {useLocale} from "next-intl";
import Link from "next/link";
import {CheckCircle2, Images, LoaderCircle} from "lucide-react";
import "@/styles/homework-exhibit.css";
import {homeworkSendable} from "@/lib/homework-exhibit";

type Answer = {id: string; studentId: string; attemptId: string; status: string; text?: string; uploads?: {contentType: string; thumbnailUrl?: string; url?: string; removed?: boolean}[]};
type Room = {id: string; title: string; status: string; linkedAssignmentId?: string; artworkCount?: number};
type Outcome = "created" | "updated" | "existing" | "occupied" | "nofile" | "changed" | "full" | "failed";
const BATCH = 5;

async function api<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(url, {method: data ? "POST" : "GET", headers: {"Content-Type": "application/json"}, ...(data ? {body: JSON.stringify(data)} : {})});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "다시 시도해 주세요.");
  return body as T;
}

/** 전시실로 보내기: hang chosen homework in an exhibition at any time. Rooms are also what the class book is made from. */
export default function HomeworkExhibit({assignment, students, submissions}: {assignment: {id: string; classId: string; title: string; sync?: {exhibitionId: string | null}}; students: {id: string; name: string; number: number}[]; submissions: Answer[]}) {
  const en = useLocale() === "en", linked = assignment.sync?.exhibitionId || "";
  const [open, setOpen] = useState(false), [rooms, setRooms] = useState<Room[]>([]), [roomId, setRoomId] = useState(linked || "new"), [title, setTitle] = useState(assignment.title.slice(0, 120));
  const [picked, setPicked] = useState<string[]>([]), [withText, setWithText] = useState(true), [loading, setLoading] = useState(false), [sent, setSent] = useState<number | null>(null), [error, setError] = useState("");
  const [result, setResult] = useState<{room: {id: string; title: string}; outcomes: Record<string, Outcome>} | null>(null);
  const requestId = useRef(crypto.randomUUID()), busy = sent !== null;
  const rows = submissions.map(answer => ({answer, student: students.find(student => student.id === answer.studentId), sendable: homeworkSendable(answer.uploads)})).sort((a, b) => (a.student?.number ?? 999) - (b.student?.number ?? 999));
  const sendable = rows.filter(row => row.sendable === "ok"), all = sendable.length > 0 && picked.length === sendable.length;

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setError("");
    api<{exhibitions: Room[]}>(`/api/exhibitions?classId=${encodeURIComponent(assignment.classId)}`)
      // A room that another homework fills by itself would replace what is sent there.
      .then(data => {if (active) setRooms(data.exhibitions.filter(room => !room.linkedAssignmentId || room.linkedAssignmentId === assignment.id));})
      .catch(cause => {if (active) setError(cause.message);}).finally(() => {if (active) setLoading(false);});
    return () => {active = false;};
  }, [open, assignment.classId, assignment.id]);

  async function send() {
    if (busy || !picked.length) return;
    setSent(0); setError(""); setResult(null);
    const queue = sendable.filter(row => picked.includes(row.answer.id)).map(row => ({id: row.answer.id, version: row.answer.attemptId})), outcomes: Record<string, Outcome> = {};
    let target = roomId === "new" ? "" : roomId;
    try {
      // Small batches: every picture is redrawn for the room, and the count moves as they finish.
      for (let start = 0; start < queue.length; start += BATCH) {
        const batch = queue.slice(start, start + BATCH);
        const done = await api<{exhibition: {id: string; title: string}; results: {id: string; outcome: Outcome}[]}>(`/api/assignments/${encodeURIComponent(assignment.id)}/exhibit`, {submissions: batch, includeText: withText, ...(target ? {exhibitionId: target} : {newRoom: {title: title.trim(), requestId: requestId.current}})});
        if (!target) {target = done.exhibition.id; setRooms(old => [{...done.exhibition, status: "open"}, ...old.filter(room => room.id !== done.exhibition.id)]); setRoomId(target); requestId.current = crypto.randomUUID();}
        done.results.forEach(row => {outcomes[row.id] = row.outcome;});
        setSent(Math.min(start + BATCH, queue.length)); setResult({room: done.exhibition, outcomes: {...outcomes}});
      }
      setPicked(old => old.filter(id => outcomes[id] === "failed"));
    } catch (cause) {setError(cause instanceof Error ? cause.message : "다시 시도해 주세요."); setPicked(old => old.filter(id => !outcomes[id] || outcomes[id] === "failed"));}
    finally {setSent(null);}
  }

  const names = (kinds: Outcome[]) => rows.filter(row => result && kinds.includes(result.outcomes[row.answer.id])).map(row => row.student?.name || (en ? "Student" : "우리 반 작가"));
  const good = names(["created", "updated"]).length, notes = result ? ([
    [names(["existing"]), en ? "already there" : "이미 걸려 있어요"],
    [names(["occupied"]), en ? "already has another work in this room, so it was left alone. Pick another room" : "이 전시실에 다른 작품이 이미 있어서 그대로 뒀어요. 다른 전시실을 골라 보내 주세요"],
    [names(["changed"]), en ? "changed the homework meanwhile. Refresh and send again" : "그사이 숙제가 바뀌었어요. 새로고침한 뒤 다시 보내 주세요"],
    [names(["full"]), en ? "not sent: the room or storage is full" : "전시실이나 저장 공간이 가득 차서 못 보냈어요"],
    [names(["failed", "nofile"]), en ? "could not be sent. Try again" : "보내지 못했어요. 다시 시도해 주세요"],
  ] as [string[], string][]).filter(([who]) => who.length) : [];

  return <section className="homework-exhibit">
    <button type="button" className="ws-button ws-button-light" aria-expanded={open} onClick={() => setOpen(!open)}><Images size={17}/>{en ? "Send to an exhibition" : "전시실로 보내기"}</button>
    {open && <div className="hx-panel">
      <h3>{en ? "Choose homework to hang" : "전시실에 걸 숙제 고르기"}</h3>
      <p>{en ? "Works in an exhibition also go into the class book. The homework itself stays as it is; the room gets a copy of the first picture or video." : "전시실에 걸린 작품은 문집에도 들어가요. 숙제는 그대로 두고, 첫 번째 사진이나 영상을 전시실에 걸어요."}</p>
      {loading ? <LoaderCircle className="ws-spin" size={20}/> : <>
        <label className="ws-field"><span>{en ? "Exhibition" : "보낼 전시실"}</span><select value={roomId} disabled={busy} onChange={event => {setRoomId(event.target.value); setResult(null);}}>
          <option value="new">{en ? "Make a new exhibition" : "새 전시실 만들기"}</option>
          {rooms.map(room => <option key={room.id} value={room.id}>{room.title}{room.id === linked ? (en ? " (linked)" : " (이 숙제와 연동)") : room.status === "draft" ? (en ? " (draft, not in the class book yet)" : " (준비 중 · 열어야 문집에 들어가요)") : ""}</option>)}
        </select></label>
        {roomId === "new" && <label className="ws-field"><span>{en ? "Exhibition title" : "새 전시실 이름"}</span><input value={title} maxLength={120} disabled={busy} onChange={event => setTitle(event.target.value)}/><small className="ws-small">{en ? "Your class can see it right away." : "만들면 우리 반 학생에게 바로 보여요."}</small></label>}
        <div className="hx-tools"><span>{en ? `${picked.length} selected` : `${picked.length}명 선택`}</span><button type="button" className="ws-button ws-button-light" disabled={busy || !sendable.length} onClick={() => setPicked(all ? [] : sendable.map(row => row.answer.id))}>{all ? (en ? "Clear" : "모두 해제") : en ? "Select all" : "모두 고르기"}</button></div>
        {!rows.length ? <p className="hx-empty">{en ? "Nobody has handed this in yet." : "아직 제출한 학생이 없어요."}</p> : <ul className="hx-list">{rows.map(({answer, student, sendable: state}) => {
          const picture = answer.uploads?.find(upload => upload.thumbnailUrl || (upload.url && upload.contentType.startsWith("image/")));
          return <li key={answer.id}><label className={state === "ok" ? "" : "is-off"}>
            <input type="checkbox" disabled={busy || state !== "ok"} checked={picked.includes(answer.id)} onChange={event => setPicked(old => event.target.checked ? [...old, answer.id] : old.filter(id => id !== answer.id))}/>
            {picture && state === "ok" ? <img src={picture.thumbnailUrl || picture.url} alt="" loading="lazy" decoding="async"/> : <span className="hx-blank" aria-hidden="true"/>}
            <span className="hx-who"><strong>{student ? `${student.number}. ${student.name}` : en ? "Former student" : "명단에 없는 학생"}</strong><small>{state === "removed" ? (en ? "Files were cleared" : "파일을 정리해서 보낼 수 없어요") : state === "none" ? (en ? "No picture or video" : "사진·영상이 없어 전시실에 걸 수 없어요") : answer.text?.trim() || (answer.status === "done" ? (en ? "Reviewed" : "검토 완료") : en ? "Handed in" : "제출됨")}</small></span>
          </label></li>;
        })}</ul>}
        <label className="hx-check"><input type="checkbox" checked={withText} disabled={busy} onChange={event => setWithText(event.target.checked)}/>{en ? "Show what the student wrote as the caption" : "학생이 쓴 글도 작품 설명으로 넣기"}</label>
        <button type="button" className="ws-button ws-button-primary" disabled={busy || !picked.length || (roomId === "new" && !title.trim())} onClick={() => void send()}>{busy ? <LoaderCircle className="ws-spin" size={16}/> : <Images size={16}/>}{busy ? (en ? `Sending ${sent}/${picked.length}` : `보내는 중 ${sent}/${picked.length}`) : en ? "Send to the exhibition" : "전시실로 보내기"}</button>
      </>}
      {error && <p className="ws-form-error" role="alert">{error}</p>}
      {result && !busy && <div className="hx-result" role="status">
        <p><CheckCircle2 size={16}/>{en ? `${good} hung in "${result.room.title}"` : `"${result.room.title}"에 ${good}점을 걸었어요`} <Link href={`/teacher/exhibitions?exhibition=${encodeURIComponent(result.room.id)}`}>{en ? "Open" : "전시실 열기"}</Link></p>
        {notes.map(([who, note]) => <p key={note}><strong>{who.join(", ")}</strong>: {note}</p>)}
      </div>}
    </div>}
  </section>;
}
