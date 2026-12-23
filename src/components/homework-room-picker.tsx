"use client";

import {useEffect, useState} from "react";
import {Check} from "lucide-react";
import "@/styles/homework-exhibit.css";
import {CLASSIC_STICKER, HALL_KINDS, hallFamily, hallName, hallOf, isHallId, type HallKind} from "@/lib/exhibition-halls";
import {isSpaceTheme, spaceThemePreview} from "@/lib/space-exhibition/themes";
import {isOceanTheme, oceanThemePreview} from "@/lib/ocean-exhibition/themes";
import {isStoneTheme, stoneThemePreview} from "@/lib/stone-exhibition/themes";
import {isWallTheme, WALL_THEMES, wallThemePreview} from "@/lib/wall-exhibition/themes";

export type ClassRoom = {id: string; title: string; status: string; artworkCount?: number; theme?: HallKind};
/** 'new' opens a room in the chosen 전시관; anything else is the id of a room the class already has. */
export type RoomChoice = {room: string; theme: HallKind};
const HALLS = HALL_KINDS.filter(isHallId), MAX_PAGES = 10;
const LOOKS = ["stone", ...WALL_THEMES] as const;
const preview = (kind: HallKind) => isWallTheme(kind) ? wallThemePreview(kind) : isStoneTheme(kind) ? stoneThemePreview() : isSpaceTheme(kind) ? spaceThemePreview(kind) : isOceanTheme(kind) ? oceanThemePreview(kind) : CLASSIC_STICKER[kind];

/** Every room of one class, newest first (the list API answers in pages). `complete` says none was left out. */
export function useClassRooms(classId: string, enabled: boolean) {
  const [state, setState] = useState<{rooms: ClassRoom[]; loading: boolean; complete: boolean; error: boolean}>({rooms: [], loading: false, complete: false, error: false});
  useEffect(() => {
    if (!enabled || !classId) return;
    let active = true;
    setState({rooms: [], loading: true, complete: false, error: false});
    (async () => {
      const rooms: ClassRoom[] = [];
      let cursor: string | null = null, page = 0;
      do {
        const response: Response = await fetch(`/api/exhibitions?classId=${encodeURIComponent(classId)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, {cache: "no-store"});
        if (!response.ok) throw new Error("ROOMS");
        const data: {exhibitions: ClassRoom[]; hasMore: boolean; nextCursor: string | null} = await response.json();
        rooms.push(...data.exhibitions); cursor = data.hasMore ? data.nextCursor : null; page++;
      } while (cursor && page < MAX_PAGES && active);
      if (active) setState({rooms, loading: false, complete: !cursor, error: false});
    })().catch(() => {if (active) setState({rooms: [], loading: false, complete: false, error: true});});
    return () => {active = false;};
  }, [classId, enabled]);
  const add = (room: ClassRoom) => setState(old => ({...old, rooms: [room, ...old.rooms.filter(item => item.id !== room.id)]}));
  return {...state, add};
}

/** Which exhibition homework goes to: a room of the class, or a new one in a chosen 전시관. */
export default function HomeworkRoomPicker({rooms, loading, error, linked, value, onChange, disabled, en}: {rooms: ClassRoom[]; loading: boolean; error: boolean; linked?: string | null; value: RoomChoice; onChange: (value: RoomChoice) => void; disabled?: boolean; en: boolean}) {
  const note = (room: ClassRoom) => [
    en ? `${room.artworkCount ?? 0} works` : `작품 ${room.artworkCount ?? 0}점`,
    room.id === linked ? (en ? "linked to this homework" : "이 숙제와 연동") : "",
    room.status === "draft" ? (en ? "draft, hidden from students" : "준비 중 · 학생에게 안 보임") : room.status === "closed" ? (en ? "closed" : "마감") : "",
  ].filter(Boolean).join(" · ");
  return <div className="hr-picker">
    <label className="ws-field"><span>{en ? "Exhibition" : "걸 전시실"}</span><select value={value.room} disabled={disabled} onChange={event => onChange({...value, room: event.target.value})}>
      <option value="new">{en ? "Make a new exhibition" : "새 전시실 만들기"}</option>
      {value.room !== "new" && !rooms.some(room => room.id === value.room) && <option value={value.room}>{en ? "Current exhibition" : "지금 연동된 전시실"}</option>}
      {rooms.length > 0 && <optgroup label={en ? "Our exhibitions" : "우리 반 전시실"}>{rooms.map(room => <option key={room.id} value={room.id}>{room.title} ({note(room)})</option>)}</optgroup>}
    </select></label>
    {loading && <p className="hr-note" role="status">{en ? "Loading your exhibitions…" : "우리 반 전시실을 불러오는 중이에요…"}</p>}
    {error && <p className="hr-note" role="alert">{en ? "Could not load your exhibitions. You can still make a new one." : "우리 반 전시실을 불러오지 못했어요. 새 전시실은 만들 수 있어요."}</p>}
    {value.room === "new" ? <><div className="hr-halls" role="radiogroup" aria-label={en ? "Exhibition hall" : "전시관"}>
      {HALLS.map(kind => <button type="button" key={kind} role="radio" aria-checked={hallOf(value.theme) === kind} disabled={disabled} className={`hr-hall is-${hallFamily(kind)}`} onClick={() => onChange({...value, theme: kind})}>
        <img src={preview(kind)} alt="" loading="lazy" decoding="async"/><span>{hallName(kind, en ? "en" : "ko")}</span>{hallOf(value.theme) === kind && <Check size={13} aria-hidden="true"/>}
      </button>)}
    </div>
    {hallOf(value.theme) === "stone" && <><p className="hr-note">{en ? "How the room looks" : "전시실 모습"}</p><div className="hr-halls hr-looks" role="radiogroup" aria-label={en ? "Room look" : "전시실 모습"}>
      {LOOKS.map(kind => <button type="button" key={kind} role="radio" aria-checked={value.theme === kind} disabled={disabled} className="hr-hall is-stone" onClick={() => onChange({...value, theme: kind})}>
        <img src={preview(kind)} alt="" loading="lazy" decoding="async"/><span>{kind === "stone" ? (en ? "Walk around" : "돌아다니며 보기") : hallName(kind, en ? "en" : "ko")}</span>{value.theme === kind && <Check size={13} aria-hidden="true"/>}
      </button>)}
    </div></>}</> : <p className="hr-note">{en ? "Works already in the room stay. New ones hang beside them." : "전시실에 있던 작품은 그대로 두고, 이 숙제 작품을 새로 걸어요."}</p>}
  </div>;
}
