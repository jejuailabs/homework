"use client";

import {classroomOrder} from "@/lib/exhibition-world-layout";
import {lockBodyScroll, lockBodyScrollWhen} from '@/lib/body-scroll-lock';
import {useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode} from "react";
import ArtworkVideo, {VideoPlayContext} from "@/components/artwork-video";
import dynamic from "next/dynamic";
import Link from "next/link";
import {usePathname, useRouter, useSearchParams} from "next/navigation";

import {useLocale, useTranslations} from "next-intl";
import {exhibitionDateLabel} from "@/lib/exhibition-date";
import {BookOpen, Music, Globe2, Landmark, Moon, Orbit, Archive, ArrowLeft, ArrowRight, CalendarDays, Camera, Check, CheckCircle2, ChevronDown, Clock3, Cloud, DoorOpen, Flower2, Heart, ImagePlus, Images, LayoutGrid, Leaf, LoaderCircle, LockKeyhole, Mail, Maximize2, Minimize2, MoreHorizontal, Palette, Plus, RefreshCw, Send, Settings2, Sparkles, Stamp, Trash2, Upload, Users, Waves, X, ScanLine, Undo2} from "lucide-react";
import {TIDYING_MS} from "@/modules/photo-tidy/policy";
import ExhibitionUploadDialog from './exhibition-upload-dialog';
import ExhibitionDateBulk from './exhibition-date-bulk';
import ExhibitionArtistLink from './exhibition-artist-link';
import ExhibitionDelete, {HallDelete} from './exhibition-delete';
import {ExhibitionEntry, TeacherHallList, ThemedHallLobby} from './exhibition-halls';
import {DEFAULT_HALL, hallFamily, hallName, hallOf, latestHall, summarizeHalls, type HallKind} from '@/lib/exhibition-halls';
import ExhibitionShare from './exhibition-share';
import StoneHallMain from './stone-hall-main';
import {hallScreen} from '@/lib/hall-index';
import ExhibitionArchive, {TagField, archiveFilterFromUrl} from './exhibition-archive';
import {autoTags, type ArchiveFilter} from '@/lib/exhibition-tags';
import ArtworkExtensions from '@/modules/artwork-extensions/slot';
import DrawerButton from '@/modules/class-book/drawer-button';
import ArtworkModuleReview, {type ArtworkReviewKind} from '@/modules/artwork-extensions/review';
import ArtworkModuleSettings from '@/modules/artwork-extensions/settings';
const DigitalArtbook = dynamic(() => import('@/modules/digital-artbook/panel'), {ssr: false});
import {moduleOptions} from '@/modules/artwork-extensions/types';
import {useExhibitionViewport} from './use-exhibition-viewport';
import {useVerifiedViewer} from './viewer-context';
import {artworkToday} from '@/lib/exhibition-metadata';
import '@/styles/exhibition-sharing.css';
import type {ArtReaction, ArtworkStatus, Exhibition, ExhibitionArtwork, ExhibitionClass, ExhibitionComment, ExhibitionDetailResponse, ExhibitionListResponse, ExhibitionStatus, ExhibitionStudent} from "@/lib/exhibition-types";
import "@/styles/exhibition-visit.css";

const ExhibitionWorld = dynamic(() => import("./exhibition-world"), {ssr: false, loading: () => <div className="ex-world-loading" role="status"><img src="/characters/otter-moa.webp" alt=""/><LoaderCircle className="spin" size={28}/></div>});
const SpaceExhibitionWorld = dynamic(() => import("./space-exhibition-world"), {ssr: false, loading: () => <div className="ex-world-loading" role="status"><img src="/characters/otter-moa.webp" alt=""/><LoaderCircle className="spin" size={28}/></div>});
import {isStoneTheme, isWalkTheme, STONE_THEME_TEXT, stoneThemePreview} from "@/lib/stone-exhibition/themes";
import {isWallTheme, WALL_THEMES, WALL_THEME_TEXT, wallThemePreview} from "@/lib/wall-exhibition/themes";
import "@/styles/wall-exhibition.css";
import {SPACE_THEMES, SPACE_THEME_TEXT, spaceThemePreview} from "@/lib/space-exhibition/themes";
const WallExhibitionWorld = dynamic(() => import("./wall-exhibition-world"), {ssr: false, loading: () => <div className="ex-world-loading" role="status"><img src="/characters/otter-moa.webp" alt=""/><LoaderCircle className="spin" size={28}/></div>});
const OceanExhibitionWorld = dynamic(() => import("./ocean-exhibition-world"), {ssr: false, loading: () => <div className="ex-world-loading" role="status"><img src="/characters/otter-moa.webp" alt=""/><LoaderCircle className="spin" size={28}/></div>});
import {isOceanTheme, OCEAN_THEMES, OCEAN_THEME_TEXT, oceanThemePreview} from "@/lib/ocean-exhibition/themes";
import VoiceButton from "@/modules/attachments/voice-button";
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const reactionKinds = ["music", "colors", "story"] as const;
const reactionIcons = {music: Music, colors: Palette, story: BookOpen};
/** Children get the new entry (recent rooms + 전시관) instead of the old 3D village (kept behind this switch). */
const KIDS_ENTRY = true;
const roomThemeIcons = {stone: Landmark, "wall-classic": Landmark, "wall-white": Landmark, "wall-hanok": Landmark, "wall-dark": Landmark, "wall-dolsum": Landmark, cozy: Palette, forest: Leaf, sky: Cloud, ocean: Waves, earth: Globe2, moon: Moon, saturn: Orbit, coral: Waves, kelp: Waves, abyss: Waves, lagoon: Waves};
function RoomThemeIcon({theme, size = 16}: {theme?: Exhibition["theme"]; size?: number}) {const Icon = roomThemeIcons[theme || "cozy"] || Palette; return <Icon size={size}/>;}
type Role = "teacher" | "student";
type QueuedPhoto = {id: string; file: File; preview: string; title: string; description: string; studentId: string; uploadId?: string};

class ExhibitionRequestError extends Error {
  constructor(code: string, readonly status: number) {super(code);}
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {...init, cache: "no-store", headers: {"Content-Type": "application/json", ...init?.headers}});
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new ExhibitionRequestError(body.code || "REQUEST_FAILED", response.status);
  return body as T;
}

function restoreDialogFocus(previous: HTMLElement | null) {
  const target = previous?.isConnected ? previous : document.querySelector<HTMLElement>(".ex-visit-dialog[open] .ex-world canvas") || document.querySelector<HTMLElement>(".ex-world--classroom canvas") || document.querySelector<HTMLElement>(".ex-visit-breadcrumb button");
  target?.focus({preventScroll: true});
}

function Dialog({title, children, onClose, busy = false, wide = false}: {title: string; children: ReactNode; onClose: () => void; busy?: boolean; wide?: boolean}) {
  const t = useTranslations("exhibition"), id = useId(), dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = dialog.current;
    node?.showModal();
    return () => {node?.close(); restoreDialogFocus(previousFocus);};
  }, []);
  return <dialog ref={dialog} className={`ex-dialog ${wide ? "ex-dialog-wide" : ""}`} aria-labelledby={id} onCancel={event => {event.preventDefault(); if (!busy) onClose();}}>
    <header className="ex-dialog-head"><h2 id={id}>{title}</h2><button className="ex-icon-btn" onClick={onClose} disabled={busy} aria-label={t("close")}><X size={21}/></button></header>{children}
  </dialog>;
}

function ArtworkImage({artwork, full = false}: {artwork: ExhibitionArtwork; full?: boolean}) {
  const [failed, setFailed] = useState(false), t = useTranslations("exhibition"), videoPlay = useContext(VideoPlayContext);
  const url = full ? artwork.url : artwork.thumbnailUrl || artwork.url;
  useEffect(() => {setFailed(false);}, [url]);
  if (full && artwork.videoUrl && videoPlay) return <ArtworkVideo src={artwork.videoUrl} poster={artwork.url} title={artwork.title}/>;
  if (full && artwork.videoUrl) return <video className="ex-artwork-video" src={artwork.videoUrl} poster={artwork.url} controls playsInline preload="metadata" aria-label={artwork.title}/>;
  return failed || !url ? <span className="ex-image-fallback"><Images size={32}/><small>{t("fileUnavailable")}</small></span> : <img src={url} alt={artwork.title} loading={full ? "eager" : "lazy"} onError={() => setFailed(true)}/>;
}

function VisitDialog({title, className, count, countLabel, opened, actions, children, onClose}: {title: string; className: string; count: number; countLabel?: string; opened?: string; actions?: ReactNode; children: ReactNode; onClose: () => void}) {
  const t = useTranslations("exhibition"), id = useId(), dialog = useRef<HTMLDialogElement>(null);
  const english=useLocale()==="en";
  const [expanded, setExpanded] = useState(false),[menuOpen,setMenuOpen]=useState(false);
  useExhibitionViewport(dialog);
  useEffect(() => {
    const releaseScroll = lockBodyScroll();
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = dialog.current;
    node?.showModal();
    return () => {node?.close(); releaseScroll(); restoreDialogFocus(previousFocus);};
  }, []);
  return <dialog ref={dialog} className={`ex-visit-dialog ${expanded ? "is-expanded" : ""}${menuOpen?" is-menu-open":""}`} aria-labelledby={id} onCancel={event => {event.preventDefault();if(menuOpen)setMenuOpen(false);else onClose();}}>
    <header className="ex-visit-head"><button className="ex-button" onClick={onClose}><ArrowLeft size={17}/><span>{className || t("visit.classroom")}</span></button><div className="ex-visit-title"><h2 id={id}><Flower2 size={22}/>{title}</h2><span>{countLabel ?? t("artworkCount", {count})}</span>{opened && <span className="ex-visit-date"><CalendarDays size={12} aria-hidden="true"/>{opened}</span>}</div><div className="ex-visit-controls">{actions&&<button className="ex-icon-btn ex-visit-menu-toggle" aria-label={english?"Gallery menu":"전시실 관리 메뉴"} aria-expanded={menuOpen} onClick={()=>setMenuOpen(value=>!value)}><MoreHorizontal size={21}/></button>}<button className="ex-icon-btn ex-visit-expand" onClick={() => setExpanded(value => !value)} aria-label={t(expanded ? "visit.restore" : "visit.expand")}>{expanded ? <Minimize2 size={20}/> : <Maximize2 size={20}/>}</button><button className="ex-icon-btn" onClick={onClose} aria-label={t("close")}><X size={22}/></button></div></header>
    {actions && <div className="ex-visit-actions" onClick={event=>{if((event.target as Element).closest("button"))setMenuOpen(false);}}>{opened && <span className="ex-visit-menu-date"><CalendarDays size={13} aria-hidden="true"/>{opened}</span>}{actions}</div>}
    <div className="ex-visit-content" onPointerDown={()=>setMenuOpen(false)}>{children}</div>
  </dialog>;
}

export default function ExhibitionWorkspace({role}: {role: Role}) {
  const t = useTranslations("exhibition"), common = useTranslations("common"), locale = useLocale(), router = useRouter(), path = usePathname(), teacher = role === "teacher";
  const {setVerifiedViewer, clearViewer} = useVerifiedViewer();
  const [home, setHome] = useState<ExhibitionListResponse | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const authorized = home !== null && !forbidden;
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<ExhibitionDetailResponse | null>(null);
  const [loading, setLoading] = useState(true), [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [modal, setModal] = useState<"create" | "upload" | "settings" | "building" | "share" | "review" | "artbook" | "dates" | "archive" | "deleteHall" | "deleteRoom" | null>(null);
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter | null>(null), archiveLinkRead = useRef(false);
  const [artworkId, setArtworkId] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{id: string; kind: ArtworkReviewKind} | null>(null);
  const [filter, setFilter] = useState<ArtworkStatus | "all">("all");
  const [manage, setManage] = useState(teacher);
  const [hall, setHall] = useState<HallKind | null>(null);
  // Teacher: the 전시관 building they walked into, and whether the open room shows as the 3D room (not the manage page).
  const [hallVisit, setHallVisit] = useState<HallKind | null>(null), [visitRoom, setVisitRoom] = useState(false);
  const hallRoomsRef = useRef<HTMLDivElement>(null);
  // Teacher's 작품전시: the monthly drawers of every hall on the page itself; a month or the list fills the window, and the hall management page is one button away.
  // The address says which one is open, so the menu, links and the browser's back button all agree.
  const address = useSearchParams(), screen = hallScreen(new URLSearchParams(address?.toString())), drawerMain = teacher && locale !== 'en';
  const [lastRoom, setLastRoom] = useState<string | null>(null);
  const [lobbyMenu, setLobbyMenu] = useState(false);
  const board = drawerMain && screen === 'inside' && !selectedId, cover = drawerMain && screen === 'drawers' && manage && !selectedId;
  const showScreen = (query: string) => {setHallVisit(null); setManage(true); window.history.pushState({}, "", `${window.location.pathname}${query}`); window.scrollTo({top: 0});};
  const village = !teacher && !KIDS_ENTRY && !manage;
  const visitRoot = useRef<HTMLDivElement>(null);
  useExhibitionViewport(visitRoot, !loading && authorized && village);
  useEffect(() => {
    if (loading || !authorized || !village) return;
    const query = matchMedia('(max-width:760px),(max-height:520px) and (pointer:coarse)');
    return lockBodyScrollWhen(query);
  }, [loading, authorized, village]);
  const [place, setPlace] = useState<"campus" | "classroom">("campus");
  useEffect(() => {setLobbyMenu(false);}, [manage, place]);
  const [buildingId, setBuildingId] = useState("");
  const [rooms, setRooms] = useState<Exhibition[]>([]), [roomsLoading, setRoomsLoading] = useState(false), [moreLoading, setMoreLoading] = useState(false);
  const [hasMoreRooms, setHasMoreRooms] = useState(false);
  const [busy, setBusy] = useState(false);
  const activeId = useRef("");
  const activeBuilding = useRef(""), nextCursor = useRef<string | null>(null);
  const initialClassLink = useRef<string | null>(null);
  const listRequest = useRef(0), homeRequest = useRef(0), pageBusy = useRef(false);
  const viewerActive = useRef(false);
  useEffect(() => {
    viewerActive.current = true;
    const invalidate = () => {viewerActive.current = false; listRequest.current++; homeRequest.current++; activeId.current = ""; clearViewer();};
    window.addEventListener('homework-session-ended', invalidate);
    return () => {window.removeEventListener('homework-session-ended', invalidate); invalidate();};
  }, [path, clearViewer]);
  const publishViewer = useCallback((data: ExhibitionListResponse) => {
    if (viewerActive.current && window.location.pathname === path && data.viewerRole === role && typeof data.viewerId === 'string' && data.viewerId) {
      setVerifiedViewer({uid: data.viewerId, role: data.viewerRole}, path);
    }
  }, [path, role, setVerifiedViewer]);
  const loadErrorText = useRef(t("error"));
  // Preference hydration can replace the translator; it must not restart data reads.
  useEffect(() => {loadErrorText.current = t("error");}, [t]);
  const handleAccessError = useCallback((cause: unknown) => {
    clearViewer();
    if (!(cause instanceof ExhibitionRequestError) || ![401, 403].includes(cause.status)) return false;
    // Invalidate pending reads so a late response cannot restore a denied view.
    listRequest.current++; homeRequest.current++; activeId.current = ""; pageBusy.current = false;
    setHome(null); setDetail(null); setRooms([]); setModal(null); setArtworkId(null); setReviewTarget(null); setSelectedId("");
    setLoading(false); setDetailLoading(false); setRoomsLoading(false); setMoreLoading(false);
    if (cause.status === 401) router.replace("/");
    else setForbidden(true);
    return true;
  }, [router, clearViewer]);
  const loadRooms = useCallback(async (classId: string, append = false) => {
    if (append && (!nextCursor.current || pageBusy.current)) return;
    const cursor = append ? nextCursor.current : null;
    const sequence = ++listRequest.current;
    pageBusy.current = true;
    if (append) setMoreLoading(true);
    else {setRoomsLoading(true); setMoreLoading(false); setHasMoreRooms(false); nextCursor.current = null;}
    const query = new URLSearchParams();
    if (cursor) query.set("cursor", cursor);
    try {
      const data = await request<ExhibitionListResponse>(`/api/exhibitions${query.size ? `?${query}` : ""}`);
      if (!viewerActive.current || window.location.pathname !== path || sequence !== listRequest.current) return;
      if (data.viewerRole !== role) throw new ExhibitionRequestError("FORBIDDEN", 403);
      publishViewer(data);
      setRooms(previous => append ? [...new Map([...previous, ...data.exhibitions].map(show => [show.id, show])).values()] : data.exhibitions);
      setHasMoreRooms(data.hasMore && !!data.nextCursor); nextCursor.current = data.nextCursor || null;
      setHome(previous => previous ? {...previous, halls: data.halls || previous.halls, visited: data.visited || previous.visited, mine: data.mine || previous.mine, classes: data.classes || previous.classes, profile: data.profile || previous.profile, storageUsage: data.storageUsage || previous.storageUsage} : data);
      setError("");
    } catch (cause) {if (sequence === listRequest.current && !handleAccessError(cause)) setError(loadErrorText.current);}
    finally {if (sequence === listRequest.current) {setRoomsLoading(false); setMoreLoading(false); pageBusy.current = false;}}
  }, [teacher, role, path, publishViewer, handleAccessError]);
  const loadHome = useCallback(async () => {
    const sequence = ++homeRequest.current;
    const roomSequence = ++listRequest.current;
    pageBusy.current = true; setRoomsLoading(true); setMoreLoading(false);
    // Teachers read all their rooms (every hall); students read their own class.
    const query = new URLSearchParams(teacher ? {} : {bootstrap: "1"});
    if (initialClassLink.current === null) {
      const linkedClass = teacher ? new URL(window.location.href).searchParams.get("classId") || "" : "";
      initialClassLink.current = /^[A-Za-z0-9_-]{1,200}$/.test(linkedClass) ? linkedClass : "";
    }
    const requestedClass = "";
    if (requestedClass) query.set("classId", requestedClass);
    try {
      let data: ExhibitionListResponse;
      try {
        data = await request<ExhibitionListResponse>(`/api/exhibitions?${query}`);
      } catch (cause) {
        // A stale or foreign dashboard link must not lock a teacher out of their own campus.
        // The fallback still uses the server's owner-scoped bootstrap; auth errors are not retried.
        if (!requestedClass || activeBuilding.current || !(cause instanceof ExhibitionRequestError) || ![403, 404].includes(cause.status)) throw cause;
        if (sequence !== homeRequest.current || roomSequence !== listRequest.current) return;
        initialClassLink.current = "";
        query.delete("classId");
        data = await request<ExhibitionListResponse>(`/api/exhibitions?${query}`);
      }
      if (!viewerActive.current || window.location.pathname !== path || sequence !== homeRequest.current || roomSequence !== listRequest.current) return;
      if (data.viewerRole !== role) throw new ExhibitionRequestError("FORBIDDEN", 403);
      publishViewer(data);
      setHome(data); setForbidden(false); setError("");
      const classId = data.selectedClassId || data.profile?.classId || "";
      activeBuilding.current = classId; setBuildingId(classId);
      setRooms(data.exhibitions); setHasMoreRooms(data.hasMore && !!data.nextCursor); nextCursor.current = data.nextCursor || null;
    } catch (cause) {
      if (sequence === homeRequest.current && roomSequence === listRequest.current) {
        if (!handleAccessError(cause)) setError(loadErrorText.current);
      }
    }
    finally {
      if (sequence === homeRequest.current) setLoading(false);
      if (roomSequence === listRequest.current) {setRoomsLoading(false); pageBusy.current = false;}
    }
  }, [teacher, role, path, publishViewer, handleAccessError]);
  const selectBuilding = (id: string) => {const changed = activeBuilding.current !== id; activeBuilding.current = id; setBuildingId(id); if (changed) {setRooms([]); void loadRooms(id);}};
  const enterBuilding = (id: string) => {selectBuilding(id); setPlace("classroom");};
  const loadDetail = useCallback(async (id: string, showLoading = false) => {
    if (!id) return;
    if (showLoading) setDetailLoading(true);
    try {
      const data = await request<ExhibitionDetailResponse>(`/api/exhibitions/${id}`);
      if (viewerActive.current && window.location.pathname === path && activeId.current === id) {setDetail(data); if (!teacher) {activeBuilding.current = data.exhibition.classId; setBuildingId(data.exhibition.classId);} setPlace("classroom"); setError("");}
    } catch (cause) {if (activeId.current === id && !handleAccessError(cause)) setError(loadErrorText.current);}
    finally {if (activeId.current === id) setDetailLoading(false);}
  }, [path, handleAccessError, teacher]);
  useEffect(() => {void loadHome();}, [loadHome]);
  useEffect(() => {
    const sync = (refreshRooms: boolean) => {const id = new URL(window.location.href).searchParams.get("exhibition") || ""; activeId.current = id; setSelectedId(id); setDetail(null); setArtworkId(null); setReviewTarget(null); if (refreshRooms && !id) void loadRooms(activeBuilding.current);};
    const onPopState = () => sync(true);
    sync(false); window.addEventListener("popstate", onPopState); return () => window.removeEventListener("popstate", onPopState);
  }, [loadRooms, teacher]);
  useEffect(() => {if (selectedId && authorized) void loadDetail(selectedId, true);}, [selectedId, loadDetail, authorized]);
  useEffect(() => {
    if (!selectedId || !authorized) return;
    const refresh = () => {if (document.visibilityState === "visible") void loadDetail(selectedId);};
    const timer = window.setInterval(refresh, 10 * 60 * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh);};
  }, [selectedId, loadDetail, authorized]);
  // Rooms fed by a homework room show new submissions within about 20 seconds; unchanged checks read one document.
  const linkedSince = detail?.exhibition.linkedAssignmentId || detail?.exhibition.linkedAssignmentIds?.length ? detail.exhibition.updatedAt : null;
  useEffect(() => {
    if (!selectedId || !authorized || !linkedSince) return;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const data = await request<{unchanged?: boolean}>(`/api/exhibitions/${selectedId}?since=${encodeURIComponent(linkedSince)}`).catch(() => null);
      if (data && !data.unchanged) void loadDetail(selectedId);
    };
    const timer = window.setInterval(() => void check(), 20_000);
    return () => window.clearInterval(timer);
  }, [selectedId, authorized, linkedSince, loadDetail]);

  // Photos are tidied after the upload is done: an open screen changes by itself. The 3D rooms are redrawn less often.
  const tidying = !!detail?.artworks.some(artwork => artwork.tidying), tidySince = detail?.exhibition.updatedAt, uploading = modal === "upload", in3D = !manage || visitRoom;
  useEffect(() => {
    if (!selectedId || !authorized || !tidying || !tidySince || uploading) return;
    const started = Date.now();
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      // Nothing came for a while: ask in full once, and the server no longer calls those photos unfinished.
      const late = Date.now() - started > TIDYING_MS, data = late ? {unchanged: false} : await request<{unchanged?: boolean}>(`/api/exhibitions/${selectedId}?since=${encodeURIComponent(tidySince)}`).catch(() => null);
      if (data && !data.unchanged) void loadDetail(selectedId);
    };
    const timer = window.setInterval(() => void check(), in3D ? 20_000 : 4_000);
    return () => window.clearInterval(timer);
  }, [selectedId, authorized, tidying, tidySince, uploading, in3D, loadDetail]);

  // Berry's "보관함에서 모두 보기" link: /teacher/exhibitions?archive=1&tags=…
  useEffect(() => {
    if (!teacher || loading || !authorized || archiveLinkRead.current) return;
    archiveLinkRead.current = true;
    const linked = archiveFilterFromUrl(new URL(window.location.href));
    // The drawers read the same conditions from the address themselves.
    if (linked && !board && !cover) {setArchiveFilter(linked); setModal("archive");}
    // Read once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacher, loading, authorized]);
  const openArchive = (filter: ArchiveFilter | null = null) => {setArchiveFilter(filter); setModal("archive");};
  const closeArchive = () => {
    setModal(null); setArchiveFilter(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("archive")) {["archive", "q", "tags", "from", "to", "source"].forEach(key => url.searchParams.delete(key)); window.history.replaceState({}, "", url);}
  };
  const selectShow = (id: string) => {
    activeId.current = id; setSelectedId(id); setDetail(null); setArtworkId(null); setReviewTarget(null); setError(""); setNotice(""); setFilter("all"); setPlace("classroom");
    const url = new URL(window.location.href); if (id) url.searchParams.set("exhibition", id); else url.searchParams.delete("exhibition"); window.history.pushState({}, "", url);
    window.scrollTo({top: 0, behavior: "smooth"});
    if (!id) {setVisitRoom(false); if (!teacher && KIDS_ENTRY) setManage(false); void loadRooms(activeBuilding.current);}
  };
  /** Opens a room straight into its 3D room; the manage page stays one tap away in the room menu. */
  const openRoom = (id: string) => {setLastRoom(id); setVisitRoom(true); selectShow(id);};
  const enterHall = (kind: HallKind) => {setHall(kind); setHallVisit(kind);};
  const showHallRooms = (kind: HallKind) => {setHall(kind); window.setTimeout(() => hallRoomsRef.current?.scrollIntoView({behavior: "smooth", block: "start"}), 60);};
  const refreshShow = useCallback(async () => {await Promise.all([loadDetail(activeId.current), loadRooms(activeBuilding.current)]);}, [loadDetail, loadRooms]);
  const changeStatus = async (status: ExhibitionStatus) => {
    if (!detail || busy) return;
    setBusy(true); setError("");
    try {await request(`/api/exhibitions/${detail.exhibition.id}`, {method: "PATCH", body: JSON.stringify({status})}); await refreshShow(); setNotice(t(status === "open" ? "opened" : "closedNotice"));}
    catch {setError(t("error"));} finally {setBusy(false);}
  };
  const currentBuilding = home?.classes?.find(item => item.id === buildingId) || home?.classes?.[0];
  // 전시관 = rooms grouped by theme; the server's counts cover rooms beyond the loaded page.
  // Newest hall first; halls kept with no rooms go last.
  const hallSummary = summarizeHalls(rooms), hallLatest = new Map(hallSummary.map(item => [item.kind, item.latestAt]));
  const hallList = (teacher ? home?.halls?.length ? home.halls : hallSummary.map(item => ({kind: item.kind, count: item.count})) : []).slice().sort((a, b) => (hallLatest.get(b.kind) || '').localeCompare(hallLatest.get(a.kind) || ''));
  const newestHall = latestHall(hallSummary);
  const activeHall = hall && hallList.some(item => item.kind === hall) ? hall : newestHall && hallList.some(item => item.kind === newestHall) ? newestHall : hallList[0]?.kind ?? null;
  const visibleShows = rooms.filter(show => !teacher || !activeHall || hallOf(show.theme) === activeHall);
  // Rooms keep the spot they first took: oldest first, so a new exhibition takes the next empty poster.
  const worldRooms = classroomOrder(visibleShows).map(show => ({...show, artworkCount: show.approvedCount}));
  const artworks = detail?.artworks || [];
  // A student keeps one upload per room, so a second one replaces it; the screen says so up front. Homework copies stand apart.
  const ownArtwork = !teacher && home?.profile?.id ? artworks.find(artwork => artwork.studentId === home.profile?.id && !artwork.fromHomework) : undefined;
  const approved = artworks.filter(artwork => artwork.status === "approved");
  const toCheck = artworks.filter(artwork => artwork.tidyCheck).length;
  const filtered = artworks.filter(artwork => filter === "all" || artwork.status === filter);
  const selectedArtwork = artworks.find(artwork => artwork.id === artworkId);
  const worldBuildings = teacher ? home?.classes || [] : home?.profile ? [{id: home.profile.classId, name: home.profile.className}] : [];
  const worldBuildingName = currentBuilding?.name || home?.profile?.className || "";
  const stats = useMemo(() => {
    const submitted = new Set(artworks.map(artwork => artwork.studentId).filter(Boolean));
    return {galleryTotal: artworks.length, linkedArtists: submitted.size, submitted: submitted.size, missing: (detail?.students || []).filter(student => !submitted.has(student.id)).length, pending: artworks.filter(artwork => artwork.status === "pending").length, approved: approved.length};
  }, [artworks, approved.length, detail?.students]);

  if (loading) return <div className="ex-loading" role="status"><img src="/characters/otter-moa.webp" alt=""/><LoaderCircle className="spin" size={24}/><p>{t("loading")}</p></div>;
  if (forbidden) return <div className="ex-empty"><LockKeyhole size={38}/><p role="alert">{common("forbidden")}</p><button className="ex-button" onClick={() => router.replace("/")}>{common("back")}</button></div>;
  if (!home) return <div className="ex-empty"><Palette size={38}/><p role="alert">{error}</p><button className="ex-button" onClick={() => void loadHome()}><RefreshCw size={17}/>{t("retry")}</button></div>;

  return <div ref={visitRoot} className={`ex-workspace${village ? ' is-visit-mode' : ''}${village && lobbyMenu ? ' is-lobby-menu-open' : ''}`}>
    {village && <header className="ex-lobby-header">
      <button className="ex-icon-btn" aria-label={place === 'classroom' ? (locale === 'en' ? 'Back to schoolyard' : '학교 앞으로') : (locale === 'en' ? 'Leave exhibition school' : '전시학교 나가기')} onClick={() => {setLobbyMenu(false); if(place === 'classroom') setPlace('campus'); else router.push(`/${role}`);}}><ArrowLeft size={21}/></button>
      <div><small>{locale === 'en' ? 'LITTLE ART SCHOOL' : '우리들의 작은 전시학교'}</small><strong>{place === 'classroom' ? worldBuildingName : (locale === 'en' ? 'Welcome to our school' : '우리 반 이야기를 만나러 가요')}</strong></div>
      <button className="ex-icon-btn" aria-label={locale === 'en' ? 'School menu' : '전시학교 메뉴'} aria-expanded={lobbyMenu} onClick={() => setLobbyMenu(value => !value)}>{lobbyMenu ? <X size={21}/> : <MoreHorizontal size={21}/>}</button>
    </header>}
    {error && <div className="ex-alert" role="alert"><span>{error}</span><button onClick={() => void (selectedId ? loadDetail(selectedId, true) : loadHome())}>{t("retry")}</button></div>}
    {notice && <div className="ex-notice" role="status"><CheckCircle2 size={18}/><span>{notice}</span><button className="ex-icon-btn" onClick={() => setNotice("")} aria-label={t("close")}><X size={16}/></button></div>}
    {!board && <div className="ex-experience-heading"><div><span className="ex-eyebrow"><Flower2 size={15}/>{t("eyebrow")}</span><h1>{t(manage && !cover ? "visit.manageTitle" : "title")}</h1></div><div className="ex-experience-actions">{(teacher || manage || !KIDS_ENTRY) && <button className="ex-button" aria-pressed={!manage} onClick={() => setManage(value => !value)}>{manage ? <DoorOpen size={18}/> : <LayoutGrid size={18}/>} {t(manage ? teacher ? "halls.studentView" : "visit.returnVisit" : teacher ? "visit.manage" : "visit.list")}</button>}{drawerMain && !cover && !selectedId && <button className="ex-button" onClick={() => showScreen('')}><CalendarDays size={18}/> 서랍장</button>}{teacher && <button className="ex-button" onClick={() => openArchive()}><Archive size={18}/> {locale === "en" ? "Archive" : "보관함"}</button>}{teacher && <a className="ex-button" href="/teacher/books" style={{textDecoration: "none"}}><BookOpen size={18}/> {locale === "en" ? "Make a class book" : "문집 만들기"}</a>}{teacher && <button className="ex-button ex-primary" onClick={() => setModal(selectedId && detail ? "upload" : home.classes?.length ? "create" : "building")}>{selectedId && detail ? <ImagePlus size={18}/> : <Plus size={18}/>} {t(selectedId && detail ? "upload" : home.classes?.length ? "create" : "createBuilding")}</button>}</div></div>}
    {teacher && <StoneHallMain active={board || cover} address={address?.toString() ?? ''} classes={home.classes || []} startRoom={lastRoom} onOpen={openRoom} onHome={() => router.push('/teacher')} onManage={() => showScreen('?manage=1')} onCreate={() => setModal(home.classes?.length ? 'create' : 'building')}/>}
    {village && <>
      <div className="ex-visit-breadcrumb"><button onClick={() => setPlace("campus")} aria-current={place === "campus" ? "page" : undefined}>{t("visit.campus")}</button>{place === "classroom" && <><ChevronDown size={13}/><span>{worldBuildingName}</span></>}<span className="ex-private"><LockKeyhole size={13}/>{t("private")}</span></div>
      <ExhibitionWorld companion={home.profile?.companion} stage={place} buildings={worldBuildings} buildingName={worldBuildingName} rooms={worldRooms} artworks={[]} locale={locale} paused={!!selectedId || !!modal} onEnterBuilding={enterBuilding} onEnterRoom={selectShow} onSelectArtwork={setArtworkId} onExit={() => setPlace("campus")}/>
      <div className="ex-visit-caption"><img src="/characters/otter-moa.webp" alt=""/><p>{t(place === "campus" ? "visit.campusHint" : "visit.classroomHint")}</p>{teacher && place === "campus" && <button className="ex-button" onClick={() => setModal("building")}><Plus size={16}/>{t("createBuilding")}</button>}<button className="ex-icon-btn" onClick={() => void loadHome()} aria-label={t("refresh")}><RefreshCw size={18}/></button></div>
      {place === "classroom" && roomsLoading && <p role="status" className="ex-visit-list-status"><LoaderCircle className="spin" size={18}/>{t("loadingRooms")}</p>}
      {place === "classroom" && !roomsLoading && !visibleShows.length && <div className="ex-visit-empty"><p>{t(teacher ? "emptyTeacher" : "emptyStudent")}</p>{teacher && <button className="ex-button ex-primary" onClick={() => setModal("create")}><Plus size={17}/>{t("create")}</button>}</div>}
      {place === "classroom" && hasMoreRooms && <div className="ex-more-rooms"><button className="ex-button" disabled={roomsLoading || moreLoading} onClick={() => void loadRooms(activeBuilding.current, true)}><ChevronDown size={17}/>{t(moreLoading ? "loadingMore" : "loadMoreRooms")}</button></div>}
    </>}
    {!board && !manage && !village && <>
      {teacher && <p className="ex-form-hint ex-preview-note"><Users size={14}/>{t("halls.previewNote")}</p>}
      {roomsLoading && !rooms.length ? <div className="ex-list-loading" role="status"><LoaderCircle size={22} className="spin"/><p>{t("loadingRooms")}</p></div> : <ExhibitionEntry rooms={rooms} visited={home.visited || []} mine={home.mine || []} locale={locale} onOpen={selectShow}/>}
      {hasMoreRooms && <div className="ex-more-rooms"><button className="ex-button" disabled={roomsLoading || moreLoading} onClick={() => void loadRooms(activeBuilding.current, true)}><ChevronDown size={17}/>{t(moreLoading ? "loadingMore" : "loadMoreRooms")}</button></div>}
    </>}
    {!board && !cover && manage && (!selectedId || visitRoom ? <>
      {teacher && !!hallList.length && <section className="ex-buildings ex-halls"><div className="ex-buildings-heading"><h2>{t("halls.title")}</h2><span className="ex-form-hint">{t("halls.hint")}</span></div><TeacherHallList halls={hallList} selected={activeHall} latest={newestHall} locale={locale} onSelect={enterHall} onPreview={showHallRooms}/></section>}
      <div ref={hallRoomsRef} className="ex-section-heading ex-hall-rooms-anchor"><div><span className="ex-eyebrow">{teacher && activeHall ? hallName(activeHall, locale) : t("exhibitionCount", {count: visibleShows.length})}</span><h2>{t(teacher ? "halls.rooms" : "exhibitions")}</h2></div><div className="ex-heading-actions">{teacher && !!home.classes?.length && <button className="ex-button" onClick={() => setModal("create")}><Plus size={16}/>{t("create")}</button>}{teacher && activeHall && <button className="ex-button ex-danger-outline" onClick={() => setModal("deleteHall")}><Trash2 size={16}/>{t("deleteHall")}</button>}<button className="ex-icon-btn" onClick={() => void loadHome()} aria-label={t("refresh")}><RefreshCw size={19}/></button></div></div>
      {roomsLoading ? <div className="ex-list-loading" role="status"><LoaderCircle size={22} className="spin"/><p>{t("loadingRooms")}</p></div> : !visibleShows.length ? <section className="ex-empty ex-home-empty"><div className="ex-empty-frame"><Images size={36}/><Flower2 size={20}/></div><h3>{t(teacher && activeHall ? "halls.emptyHallTitle" : "emptyTitle")}</h3><p>{t(teacher ? home.classes?.length ? activeHall ? "halls.emptyHall" : "halls.firstRoom" : "noClasses" : "emptyStudent")}</p>{teacher && home.classes?.length ? <button className="ex-button" onClick={() => setModal("create")}><Plus size={18}/>{t("create")}</button> : null}</section> : <div className="ex-show-grid">{visibleShows.map((show, index) => <button className={`ex-show-card ex-show-theme-${show.theme || "cozy"}`} key={show.id} onClick={() => teacher ? openRoom(show.id) : selectShow(show.id)}><div className="ex-show-cover"><div className="ex-card-mini-frame"><RoomThemeIcon theme={show.theme} size={31}/><span/><span/></div><Flower2 className="ex-cover-flower" size={30}/><span className={`ex-status ex-status-${show.status}`}>{t(show.status)}</span><img src={`/characters/${index % 3 === 0 ? "otter-moa" : index % 3 === 1 ? "cat-mochi" : "hamster-kong"}.webp`} alt=""/></div><div className="ex-show-copy"><div className="ex-show-labels"><span className="ex-show-class"><Users size={13}/>{show.className}</span><span className="ex-show-theme-label"><RoomThemeIcon theme={show.theme} size={12}/>{t(`themes.${show.theme || "cozy"}`)}</span></div><h3>{show.title}</h3>{teacher && !!show.tags?.length && <div className="ex-show-tags">{show.tags.slice(0, 4).map(tag => <span key={tag} className="ex-tag">#{tag}</span>)}</div>}<p>{show.description || t("subtitle")}</p><div className="ex-show-bottom"><span>{t("artworkCount", {count: show.approvedCount})}</span><strong>{t(teacher && show.status === "draft" ? "prepare" : "view")}<ArrowRight size={16}/></strong></div></div></button>)}</div>}
      {hasMoreRooms && <div className="ex-more-rooms"><button className="ex-button" disabled={roomsLoading || moreLoading} onClick={() => void loadRooms(activeBuilding.current, true)}>{moreLoading ? <LoaderCircle className="spin" size={17}/> : <ChevronDown size={17}/>} {t(moreLoading ? "loadingMore" : "loadMoreRooms")}</button></div>}
      <div className="ex-footer-note"><Heart size={15}/>{t("noRanking")}</div>
    </> : <>
      <button className="ex-back" onClick={() => selectShow("")}><ArrowLeft size={17}/>{t("back")}</button>
      {detailLoading && !detail ? <div className="ex-loading" role="status"><LoaderCircle className="spin" size={25}/><p>{t("loading")}</p></div> : detail && <>
        <section className="ex-show-heading"><div><div className="ex-heading-meta"><span className={`ex-status ex-status-${detail.exhibition.status}`}>{t(detail.exhibition.status)}</span><span><Users size={14}/>{detail.exhibition.className}</span><span><LockKeyhole size={13}/>{t(detail.exhibition.publicSharingEnabled && detail.exhibition.status !== "draft" ? "qrShared" : "classOnly")}</span>{exhibitionDateLabel(detail.exhibition.createdAt, locale) && <span><CalendarDays size={13}/>{exhibitionDateLabel(detail.exhibition.createdAt, locale, true)}</span>}</div><h1>{detail.exhibition.title}</h1>{teacher && !!detail.exhibition.tags?.length && <div className="ex-show-tags ex-detail-tags">{detail.exhibition.tags.map(tag => <button type="button" key={tag} className="ex-tag" title={locale === "en" ? "Find in archive" : "보관함에서 같은 태그 찾기"} onClick={() => openArchive({q: "", tags: [tag], from: "", to: "", classId: "", source: ""})}>#{tag}</button>)}</div>}<p>{detail.exhibition.description || t("subtitle")}</p></div><div className="ex-heading-actions">{(teacher || (detail.exhibition.allowStudentUploads && detail.exhibition.status === "open")) && <button className="ex-button ex-primary" onClick={() => setModal("upload")} disabled={busy}><ImagePlus size={19}/>{t(!teacher && ownArtwork ? "replacePhoto" : "upload")}</button>}{teacher && <>{detail.exhibition.status !== "draft" && <DrawerButton classId={detail.exhibition.classId} keys={approved.map(artwork => `${detail.exhibition.id}:${artwork.id}`)} en={locale === "en"} className="ex-button"/>}<button className="ex-button" onClick={()=>setModal("share")}>{t("shareQr")}</button>{teacher&&detail?.exhibition.artworkModules?.artbook.enabled&&<button type="button" className="ex-button" onClick={()=>setModal('artbook')}>{locale==='en'?'Student artbooks':'학생별 아트북'}</button>}{teacher&&<button type="button" className="ex-button" onClick={()=>setModal('review')}>{locale==='en'?'Review voices & guestbook':'음성·방명록 검토'}</button>}</>}{teacher && <button className="ex-icon-btn ex-danger-icon" onClick={() => setModal("deleteRoom")} aria-label={t("deleteRoom")} title={t("deleteRoom")}><Trash2 size={19}/></button>}{teacher && <button className="ex-icon-btn ex-settings-btn" onClick={() => setModal("settings")} aria-label={t("settings")}><Settings2 size={20}/></button>}<button className="ex-icon-btn" onClick={() => void refreshShow()} aria-label={t("refresh")}><RefreshCw size={18}/></button></div></section>
        {detail.exhibition.status !== "open" && <div className="ex-status-note"><img src="/characters/otter-moa.webp" alt=""/><p>{t(detail.exhibition.status === "draft" ? "draftHint" : "closedHint")}</p>{teacher && <button className="ex-button ex-primary" disabled={busy} onClick={() => void changeStatus("open")}>{busy ? <LoaderCircle className="spin" size={17}/> : <Sparkles size={17}/>} {t(detail.exhibition.status === "draft" ? "openAction" : "reopenAction")}</button>}</div>}
        {teacher && <section className="ex-studio"><div className="ex-studio-title"><div><span className="ex-eyebrow">{t("preparationHint")}</span><h2>{t("preparation")}</h2></div><img src="/characters/otter-moa.webp" alt=""/></div><div className="ex-stats">{(["galleryTotal", "linkedArtists", "approved"] as const).map((key, index) => <div className={`ex-stat ex-stat-${key}`} key={key}><span>{index === 0 ? <Images size={16}/> : index === 1 ? <Clock3 size={16}/> : index === 2 ? <Palette size={16}/> : <CheckCircle2 size={16}/>} {t(key)}</span><strong>{stats[key]}</strong></div>)}</div>{!!detail.students?.length && <ExhibitionArtistLink exhibitionId={detail.exhibition.id} artworks={artworks} students={detail.students} onDone={async message => {await loadDetail(detail.exhibition.id); setNotice(message);}}/>}{!!detail.students?.length && <details className="ex-roster"><summary>{t("roster")}<span>{t("receivedCount", {count: stats.submitted})}</span><ChevronDown size={16}/></summary><div className="ex-roster-grid">{detail.students?.map(student => {const own = artworks.filter(artwork => artwork.studentId === student.id); const status = own.some(artwork => artwork.status === "approved") ? "approved" : own.some(artwork => artwork.status === "pending") ? "pending" : own.length ? "revision" : "missing"; return <div className={`ex-roster-student ex-roster-${status}`} key={student.id} aria-label={t("rosterStatus", {name: student.name, status: t(status)})}><span>{student.number}</span><strong>{student.name}</strong><small>{t(status)}</small></div>;})}</div></details>}</section>}
        {!teacher && detail.passport && <section className="ex-passport"><div className="ex-passport-copy"><Stamp size={23}/><div><h2>{t("passport")}</h2><p>{t("passportHint")}</p></div></div><div className="ex-stamps">{(["artist", "thoughtfulComment"] as const).map(key => <div className={`ex-stamp ${detail.passport?.[key] ? "earned" : ""}`} key={key} title={t(detail.passport?.[key] ? "stampEarned" : "stampWaiting")}><Flower2 size={26}/><span>{t(key === "artist" ? "artistStamp" : "commentStamp")}</span>{detail.passport?.[key] && <Check size={12}/>}</div>)}</div></section>}
        <section className="ex-art-section"><div className="ex-section-heading"><div><span className="ex-eyebrow">{t("artworkCount", {count: approved.length})}</span><h2>{t("artworks")}</h2></div><div className="ex-view-switch" aria-label={t("artworks")}><button aria-pressed={true}><LayoutGrid size={17}/>{t("grid")}</button><button onClick={() => setManage(false)}><Images size={17}/>{t("room")}</button></div></div>
          {<>{teacher && <div className="ex-filters">{(["all", "pending", "approved", "revision"] as const).map(status => <button key={status} aria-pressed={filter === status} onClick={() => setFilter(status)}>{t(status)}<span>{status === "all" ? artworks.length : artworks.filter(artwork => artwork.status === status).length}</span></button>)}{!!artworks.length && detail.exhibition.status !== "draft" && <Link className="ex-filter-action" href={`/teacher/books/photos?class=${encodeURIComponent(detail.exhibition.classId)}`}><ScanLine size={15}/>{toCheck ? t("tidyPhotosCheck", {count: toCheck}) : t("tidyPhotos")}</Link>}{!!artworks.length && <button type="button" className="ex-filter-action" onClick={() => setModal("dates")}><CalendarDays size={15}/>{locale === "en" ? "Change dates" : "날짜 일괄 변경"}</button>}</div>}{!filtered.length ? <div className="ex-empty"><div className="ex-empty-frame"><Images size={36}/></div><h3>{t(artworks.length ? "noMatchingArtworks" : "noArtworks")}</h3>{!artworks.length && <p>{t("noArtworksHint")}</p>}</div> : <div className="ex-art-grid">{filtered.map(artwork => <button className="ex-art-card" key={artwork.id} onClick={() => setArtworkId(artwork.id)}><div className="ex-art-frame"><ArtworkImage artwork={artwork}/>{artwork.status !== "approved" && <span className={`ex-status ex-status-${artwork.status}`}>{t(artwork.status)}</span>}{artwork.tidying && <span className="ex-tidying"><LoaderCircle className="spin" size={13}/>{t("tidying")}</span>}</div><div className="ex-art-caption"><h3>{artwork.title}</h3><span>{artwork.artistName || artwork.studentName || t("unnamedArtist")}</span><small>{artwork.artworkDate || artworkToday(new Date(artwork.createdAt))}</small>{!teacher && artwork.studentId === home.profile?.id && <small>{t("ownWorks")}</small>}</div></button>)}</div>}</>}
        </section><div className="ex-footer-note"><Heart size={15}/>{t("noRanking")}</div>
      </>}
    </>)}
    {!board && teacher && manage && hallVisit && !selectedId && <VisitDialog title={hallName(hallVisit, locale)} className={t("halls.title")} count={rooms.filter(show => hallOf(show.theme) === hallVisit).length} countLabel={t("halls.roomCount", {count: rooms.filter(show => hallOf(show.theme) === hallVisit).length})} onClose={() => setHallVisit(null)} actions={<><button className="ex-button ex-primary" onClick={() => {setHall(hallVisit); setModal("create");}}><Plus size={17}/>{t("create")}</button><button className="ex-button" onClick={() => {const kind = hallVisit; setHallVisit(null); showHallRooms(kind);}}><LayoutGrid size={17}/>{t("halls.preview")}</button></>}>
      {rooms.some(show => hallOf(show.theme) === hallVisit) ? hallFamily(hallVisit) !== "classic" ? <ThemedHallLobby kind={hallVisit} rooms={rooms.filter(show => hallOf(show.theme) === hallVisit).sort((a, b) => b.createdAt.localeCompare(a.createdAt))} locale={locale} onOpen={openRoom}/> : <ExhibitionWorld companion={home.profile?.companion} stage="classroom" theme={hallFamily(hallVisit) === "classic" ? hallVisit as "cozy" | "forest" | "sky" | "ocean" : "cozy"} buildings={[]} buildingName={hallName(hallVisit, locale)} rooms={classroomOrder(rooms.filter(show => hallOf(show.theme) === hallVisit)).map(show => ({...show, artworkCount: show.approvedCount}))} artworks={[]} locale={locale} paused={!!modal} onEnterBuilding={() => {}} onEnterRoom={openRoom} onSelectArtwork={() => {}} onExit={() => setHallVisit(null)}/> : <div className="ex-visit-empty"><p>{t("halls.emptyHall")}</p></div>}
    </VisitDialog>}
    {(!manage || visitRoom) && selectedId && <VisitDialog title={detail?.exhibition.title || t("loading")} opened={exhibitionDateLabel(detail?.exhibition.createdAt, locale, true)} className={detail?.exhibition.className || worldBuildingName} count={approved.length} onClose={() => selectShow("")} actions={detail ? <>{teacher ? <><span className={`ex-status ex-status-${detail.exhibition.status}`}>{t(detail.exhibition.status)}</span>{manage && <button className="ex-button" onClick={() => setVisitRoom(false)}><LayoutGrid size={17}/>{t("halls.manageRoom")}</button>}<button className="ex-button ex-primary" onClick={() => setModal("upload")} disabled={busy}><ImagePlus size={17}/>{t("upload")}</button><button className="ex-button" onClick={() => setModal("settings")}><Settings2 size={17}/>{t("settings")}</button>{detail.exhibition.status !== "open" && <button className="ex-button" onClick={() => void changeStatus("open")} disabled={busy}><Sparkles size={16}/>{t("openAction")}</button>}</> : detail.exhibition.allowStudentUploads && detail.exhibition.status === "open" ? <button className="ex-button ex-primary" onClick={()=>setModal("upload")}><ImagePlus size={17}/>{t(ownArtwork ? "replacePhoto" : "upload")}</button> : null}{teacher && <>{detail.exhibition.status !== "draft" && <DrawerButton classId={detail.exhibition.classId} keys={approved.map(artwork => `${detail.exhibition.id}:${artwork.id}`)} en={locale === "en"} className="ex-button"/>}<button className="ex-button" onClick={()=>setModal("share")}>{t("shareQr")}</button>{teacher&&detail?.exhibition.artworkModules?.artbook.enabled&&<button type="button" className="ex-button" onClick={()=>setModal('artbook')}>{locale==='en'?'Student artbooks':'학생별 아트북'}</button>}{teacher&&<button type="button" className="ex-button" onClick={()=>setModal('review')}>{locale==='en'?'Review voices & guestbook':'음성·방명록 검토'}</button>}</>}</> : undefined}>
      {error && <div className="ex-alert" role="alert"><span>{error}</span><button onClick={() => void loadDetail(selectedId, true)}>{t("retry")}</button></div>}
      {detail ? isOceanTheme(detail.exhibition.theme) ? <OceanExhibitionWorld companion={home.profile?.companion} theme={detail.exhibition.theme} roomTitle={detail.exhibition.title} artworks={approved} locale={locale} paused={!!modal || !!artworkId} onSelectArtwork={setArtworkId} onExit={() => selectShow("")}/> : isWallTheme(detail.exhibition.theme) ? <WallExhibitionWorld theme={detail.exhibition.theme} roomTitle={detail.exhibition.title} artworks={approved} locale={locale} paused={!!modal || !!artworkId} onSelectArtwork={setArtworkId} onExit={() => selectShow("")}/> : isWalkTheme(detail.exhibition.theme) ? <SpaceExhibitionWorld companion={home.profile?.companion} theme={detail.exhibition.theme} roomTitle={detail.exhibition.title} artworks={approved} locale={locale} paused={!!modal || !!artworkId} onSelectArtwork={setArtworkId} onExit={() => selectShow("")}/> : <ExhibitionWorld companion={home.profile?.companion} stage="gallery" buildings={worldBuildings} buildingName={detail.exhibition.className} roomTitle={detail.exhibition.title} roomDate={detail.exhibition.createdAt} theme={detail.exhibition.theme} rooms={worldRooms} artworks={approved} locale={locale} paused={!!modal || !!artworkId} onEnterBuilding={enterBuilding} onEnterRoom={selectShow} onSelectArtwork={setArtworkId} onExit={() => selectShow("")}/> : <div className="ex-world-loading" role="status"><img src="/characters/otter-moa.webp" alt=""/><LoaderCircle className="spin" size={24}/><p>{t("loading")}</p></div>}
    </VisitDialog>}
    {modal==='review'&&detail&&<ArtworkModuleReview endpoint={`/api/artwork-module-review/${detail.exhibition.id}`} en={locale==='en'} onClose={()=>setModal(null)} onSelect={(id,kind)=>{setReviewTarget({id,kind});setArtworkId(id);if(!detail.artworks.some(work=>work.id===id))void refreshShow();}}/>}
    {modal==='artbook'&&detail&&teacher&&<DigitalArtbook endpoint={`/api/artbooks/${detail.exhibition.id}`} className={detail.exhibition.className} en={locale==='en'} onClose={()=>setModal(null)}/>}
    {modal === "dates" && detail && <ExhibitionDateBulk exhibitionId={detail.exhibition.id} artworks={artworks} shown={filtered} DialogComponent={Dialog} onClose={() => setModal(null)} onDone={async message => {setModal(null); await loadDetail(detail.exhibition.id); setNotice(message);}}/>}
    {modal === "archive" && teacher && <ExhibitionArchive classes={home.classes || []} initialFilter={archiveFilter} DialogComponent={Dialog} onClose={closeArchive} onOpen={id => {closeArchive(); if (teacher) openRoom(id); else selectShow(id);}} onChanged={() => void loadRooms(activeBuilding.current)}/>}
    {modal === "share" && detail && <Dialog title={t("shareQr")} onClose={()=>{setModal(null);void refreshShow();}}><ExhibitionShare id={detail.exhibition.id}/></Dialog>}
    {modal === "building" && <BuildingForm onClose={() => setModal(null)} onSaved={async id => {activeBuilding.current = id; setBuildingId(id); setPlace("classroom"); await loadHome(); setModal("create");}}/>}
    {modal === "create" && <ExhibitionForm tagSuggestions={[...new Set(rooms.flatMap(show => show.tags || []))]} classes={home.classes || []} initialClassId={currentBuilding?.id} initialTheme={hall && hall === activeHall ? hall : DEFAULT_HALL} onClose={() => setModal(null)} onSaved={async show => {setModal(null); setHall(hallOf(show.theme)); await loadHome(); selectShow(show.id); setNotice(t("created"));}}/>}
    {modal === "deleteRoom" && detail && teacher && <Dialog title={t("deleteRoom")} onClose={() => setModal(null)}><ExhibitionDelete startOpen exhibitionId={detail.exhibition.id} title={detail.exhibition.title} artworkCount={artworks.length} onCancel={() => setModal(null)} onDeleted={async () => {setModal(null); selectShow(""); await loadHome(); setNotice(t("roomDeleted"));}}/></Dialog>}
    {modal === "deleteHall" && teacher && activeHall && <Dialog title={t("deleteHall")} onClose={() => setModal(null)}><HallDelete kind={activeHall} name={hallName(activeHall, locale)} onCancel={() => setModal(null)} onDeleted={async () => {setModal(null); setHall(null); await loadHome(); setNotice(t("hallDeleted"));}}/></Dialog>}
    {modal === "settings" && detail && <ExhibitionForm tagSuggestions={[...new Set(rooms.flatMap(show => show.tags || []))]} classes={home.classes || []} exhibition={detail.exhibition} artworkCount={artworks.length} onDeleted={async () => {setModal(null); selectShow(""); await loadHome(); setNotice(t("roomDeleted"));}} onClose={() => setModal(null)} onSaved={async () => {setModal(null); await refreshShow(); setNotice(t("saved"));}}/>}
    {modal === "upload" && detail && <UploadDialog linkedStudentIds={artworks.flatMap(artwork => artwork.studentId && !artwork.fromHomework ? [artwork.studentId] : [])} voiceEnabled={detail.exhibition.artworkModules?.voice.enabled} StorageUsageComponent={StorageUsage} DialogComponent={Dialog} studentName={home.profile?.name} replacing={ownArtwork} storageUsage={home.storageUsage} teacher={teacher} exhibitionId={detail.exhibition.id} students={detail.students || []} onClose={() => {setModal(null); void refreshShow();}} onSaved={async () => {setModal(null); if(!teacher)setManage(true); await refreshShow(); setNotice(t(teacher ? "teacherUploadSuccess" : "uploadSuccess"));}}/>}
    {selectedArtwork && detail && <ArtworkDialog reviewKind={reviewTarget?.id===selectedArtwork.id?reviewTarget.kind:undefined} key={selectedArtwork.id} artwork={selectedArtwork} exhibition={detail.exhibition} teacher={teacher} studentId={home.profile?.id} students={detail.students || []} onClose={() => {setArtworkId(null);setReviewTarget(null);}} onChange={refreshShow} onReplace={() => {setArtworkId(null); setReviewTarget(null); setModal("upload");}}/>}
  </div>;
}

function BuildingForm({onClose, onSaved}: {onClose: () => void; onSaved: (id: string) => Promise<void>}) {
  const t = useTranslations("exhibition"), locale = useLocale();
  const [year, setYear] = useState(new Date().getFullYear()), [grade, setGrade] = useState("3"), [name, setName] = useState(locale === "ko" ? "3학년 1반" : "Grade 3, Class 1");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (busy || !name.trim()) return; setBusy(true); setError("");
    try {const result = await request<{class: {id: string}}>("/api/classes", {method: "POST", body: JSON.stringify({name: name.trim(), grade, year})}); await onSaved(result.class.id);}
    catch {setError(t("error"));} finally {setBusy(false);}
  };
  return <Dialog title={t("buildingTitle")} onClose={onClose} busy={busy}><form className="ex-form" onSubmit={submit}><p className="ex-form-hint">{t("buildingHint")}</p><div className="ex-form-pair"><label>{t("year")}<input type="number" min={2020} max={2100} value={year} required disabled={busy} onChange={event => setYear(Number(event.target.value))}/></label><label>{t("grade")}<select value={grade} disabled={busy} onChange={event => {setGrade(event.target.value); setName(locale === "ko" ? `${event.target.value}학년 1반` : `Grade ${event.target.value}, Class 1`);}}>{[1,2,3,4,5,6].map(value => <option key={value} value={value}>{t("gradeLabel", {grade: value})}</option>)}</select></label></div><label>{t("buildingName")}<input autoFocus required value={name} maxLength={80} placeholder={t("buildingNamePlaceholder")} disabled={busy} onChange={event => setName(event.target.value)}/></label>{error && <p className="ex-form-error" role="alert">{error}</p>}<div className="ex-form-actions"><button type="button" className="ex-button" onClick={onClose} disabled={busy}>{t("cancel")}</button><button className="ex-button ex-primary" disabled={busy || !name.trim()}>{busy ? <LoaderCircle className="spin" size={18}/> : <Plus size={18}/>} {t("createBuilding")}</button></div></form></Dialog>;
}

function ExhibitionForm({classes, exhibition, initialClassId, initialTheme, onClose, onSaved, artworkCount = 0, onDeleted, tagSuggestions = []}: {tagSuggestions?: string[]; classes: ExhibitionClass[]; exhibition?: Exhibition; initialClassId?: string; initialTheme?: Exhibition["theme"]; onClose: () => void; onSaved: (show: Exhibition) => Promise<void>; artworkCount?: number; onDeleted?: () => Promise<void>}) {
  const t = useTranslations("exhibition");
  const [title, setTitle] = useState(exhibition?.title || ""), [description, setDescription] = useState(exhibition?.description || ""), [classId, setClassId] = useState(exhibition?.classId || initialClassId || classes[0]?.id || "");
  const [artworkModules,setArtworkModules]=useState(()=>moduleOptions(exhibition?.artworkModules));
  const moduleEnglish=useLocale()==='en';
  const [commentsEnabled, setCommentsEnabled] = useState(exhibition?.commentsEnabled ?? true), [status, setStatus] = useState<ExhibitionStatus>(exhibition?.status || "draft");
  const [allowStudentUploads,setAllowStudentUploads]=useState(exhibition?.allowStudentUploads??false),[publicSharingEnabled,setPublicSharingEnabled]=useState(exhibition?exhibition.publicSharingEnabled===true:true);
  const [theme, setTheme] = useState<Exhibition["theme"]>(exhibition?.theme || initialTheme || (exhibition ? "cozy" : DEFAULT_HALL));
  // Untouched tags are left to the server, which makes them from the title and keeps them following renames.
  const [tags, setTags] = useState<string[]>(exhibition?.tags || []), [tagsTouched, setTagsTouched] = useState(false);
  const grade = classes.find(item => item.id === classId)?.grade;
  const proposed = useMemo(() => autoTags({title, description, grade, createdAt: exhibition?.createdAt || new Date().toISOString(), linkedAssignmentId: exhibition?.linkedAssignmentId}), [title, description, grade, exhibition?.createdAt, exhibition?.linkedAssignmentId]);
  const shownTags = tagsTouched || exhibition?.tagsEdited ? tags : proposed;
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (busy || !title.trim() || !classId) return; setBusy(true); setError("");
    try {const result = await request<{exhibition: Exhibition}>(`/api/exhibitions${exhibition ? `/${exhibition.id}` : ""}`, {method: exhibition ? "PATCH" : "POST", body: JSON.stringify({...(exhibition ? {title: title.trim(), description: description.trim(), commentsEnabled, status, theme, allowStudentUploads, publicSharingEnabled, artworkModules} : {title: title.trim(), description: description.trim(), classId, theme, allowStudentUploads, publicSharingEnabled, artworkModules}), ...(tagsTouched ? {tags} : {})})}); await onSaved(result.exhibition || exhibition!);}
    catch {setError(t("error"));} finally {setBusy(false);}
  };
  return <Dialog title={t(exhibition ? "settings" : "createTitle")} onClose={onClose} busy={busy}><form className="ex-form" onSubmit={submit}><p className="ex-form-hint">{t(exhibition ? "settingsHint" : "createHint")}</p><label>{t("exhibitionTitle")}<input required autoFocus value={title} maxLength={120} placeholder={t("titlePlaceholder")} onChange={event => setTitle(event.target.value)} disabled={busy}/></label><label>{t("classroom")}<select value={classId} required onChange={event => setClassId(event.target.value)} disabled={busy || !!exhibition}><option value="">{t("selectClass")}</option>{classes.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>{t("description")}<textarea rows={3} maxLength={2000} value={description} placeholder={t("descriptionPlaceholder")} onChange={event => setDescription(event.target.value)} disabled={busy}/></label><div className="ex-tag-label"><span>{moduleEnglish ? "Hashtags" : "해시태그"}</span><TagField value={shownTags} disabled={busy} en={moduleEnglish} suggestions={[...proposed, ...tagSuggestions]} onChange={next => {setTags(next); setTagsTouched(true);}}/><small>{moduleEnglish ? "Made from the title automatically. Change them freely; they help you and Berry find this room later." : "제목에서 자동으로 만들어져요. 마음대로 고칠 수 있고, 나중에 보관함과 베리가 이 전시를 찾을 때 써요."}</small></div><fieldset className="ex-theme-field"><legend>{t("roomTheme")}</legend><p className="ex-form-hint">{t("halls.themeHint")}</p><p className="ex-theme-group">{t("stoneMode")}</p><div className="ex-theme-space"><button type="button" className="ex-theme-tile ex-theme-photo" aria-pressed={isStoneTheme(theme)} disabled={busy} onClick={() => setTheme("stone")}><img src={stoneThemePreview()} alt="" loading="lazy"/><strong>{moduleEnglish ? STONE_THEME_TEXT.en : STONE_THEME_TEXT.ko}</strong><small>{moduleEnglish ? STONE_THEME_TEXT.enHint : STONE_THEME_TEXT.koHint}</small>{isStoneTheme(theme) && <Check size={13}/>}</button></div><p className="ex-theme-group">{t("wallMode")}</p><div className="ex-theme-space ex-theme-walls">{WALL_THEMES.map(value => <button type="button" key={value} className="ex-theme-tile ex-theme-photo" aria-pressed={theme === value} disabled={busy} onClick={() => setTheme(value)}><img src={wallThemePreview(value)} alt="" loading="lazy"/><strong>{moduleEnglish ? WALL_THEME_TEXT[value].en : WALL_THEME_TEXT[value].ko}</strong><small>{moduleEnglish ? WALL_THEME_TEXT[value].enHint : WALL_THEME_TEXT[value].koHint}</small>{theme === value && <Check size={13}/>}</button>)}</div><p className="ex-theme-group">{t("classicMode")}</p><div>{(["cozy", "forest", "sky", "ocean"] as const).map(value => <button type="button" key={value} className={`ex-theme-tile ex-theme-${value}`} aria-pressed={theme === value} disabled={busy} onClick={() => setTheme(value)}><span><Palette size={22}/></span>{t(`themes.${value}`)}{theme === value && <Check size={13}/>}</button>)}</div><p className="ex-theme-group">{t("spaceMode")}</p><div className="ex-theme-space">{SPACE_THEMES.map(value => <button type="button" key={value} className="ex-theme-tile ex-theme-photo" aria-pressed={theme === value} disabled={busy} onClick={() => setTheme(value)}><img src={spaceThemePreview(value)} alt="" loading="lazy"/><strong>{moduleEnglish ? SPACE_THEME_TEXT[value].en : SPACE_THEME_TEXT[value].ko}</strong><small>{moduleEnglish ? SPACE_THEME_TEXT[value].enHint : SPACE_THEME_TEXT[value].koHint}</small>{theme === value && <Check size={13}/>}</button>)}</div><p className="ex-theme-group">{t("oceanMode")}</p><div className="ex-theme-space">{OCEAN_THEMES.map(value => <button type="button" key={value} className="ex-theme-tile ex-theme-photo" aria-pressed={theme === value} disabled={busy} onClick={() => setTheme(value)}><img src={oceanThemePreview(value)} alt="" loading="lazy"/><strong>{moduleEnglish ? OCEAN_THEME_TEXT[value].en : OCEAN_THEME_TEXT[value].ko}</strong><small>{moduleEnglish ? OCEAN_THEME_TEXT[value].enHint : OCEAN_THEME_TEXT[value].koHint}</small>{theme === value && <Check size={13}/>}</button>)}</div></fieldset><label className="ex-checkbox"><input type="checkbox" checked={allowStudentUploads} disabled={busy} onChange={event=>setAllowStudentUploads(event.target.checked)}/><span>{t("allowStudentUploads")}<small>{t("studentSubmitHint")}</small></span></label><label className="ex-checkbox"><input type="checkbox" checked={publicSharingEnabled} disabled={busy} onChange={event=>setPublicSharingEnabled(event.target.checked)}/><span>{t("publicSharingEnabled")}<small>{t("publicSharingHint")}</small></span></label><ArtworkModuleSettings value={artworkModules} onChange={setArtworkModules} disabled={busy} en={moduleEnglish}/>{exhibition && <><label>{t("statusLabel")}<select value={status} onChange={event => setStatus(event.target.value as ExhibitionStatus)} disabled={busy}>{(["draft", "open", "closed"] as const).map(value => <option key={value} value={value}>{t(value)}</option>)}</select></label><label className="ex-checkbox"><input type="checkbox" checked={commentsEnabled} onChange={event => setCommentsEnabled(event.target.checked)} disabled={busy}/><span>{t("commentsEnabled")}<small>{t("commentsHint")}</small></span></label></>}{error && <p className="ex-form-error" role="alert">{error}</p>}<div className="ex-form-actions"><button type="button" className="ex-button" onClick={onClose} disabled={busy}>{t("cancel")}</button><button className="ex-button ex-primary" disabled={busy || !classId || !title.trim()}>{busy ? <LoaderCircle className="spin" size={18}/> : <Plus size={18}/>} {t(busy ? "saving" : exhibition ? "save" : "createSubmit")}</button></div>{exhibition && onDeleted && <ExhibitionDelete exhibitionId={exhibition.id} title={exhibition.title} artworkCount={artworkCount} onDeleted={onDeleted}/>}</form></Dialog>;
}

function StorageUsage({usage}: {usage: NonNullable<ExhibitionListResponse["storageUsage"]>}) {
  const t = useTranslations("exhibition"), locale = useLocale();
  const occupied = Math.max(0, usage.usedBytes) + Math.max(0, usage.reservedBytes);
  const format = (bytes: number) => {
    const unit = bytes >= 1024 ** 3 ? "GB" : "MB", divisor = unit === "GB" ? 1024 ** 3 : 1024 ** 2;
    return `${(Math.max(0, bytes) / divisor).toLocaleString(locale, {maximumFractionDigits: 1})} ${unit}`;
  };
  return <div className="ex-storage-usage"><div><span>{t("storageTitle")}</span><strong>{t("storageAvailable", {remaining: format(Math.max(0, usage.limitBytes - occupied)), total: format(usage.limitBytes)})}</strong></div><progress aria-label={t("storageUsed", {used: format(occupied)})} max={Math.max(1, usage.limitBytes)} value={Math.min(occupied, usage.limitBytes)}/>{usage.reservedBytes > 0 && <small>{t("storageUploading", {amount: format(usage.reservedBytes)})}</small>}</div>;
}

const UploadDialog = ExhibitionUploadDialog;

function ArtworkDialog({artwork, exhibition, teacher, studentId, students, onClose, onChange, onReplace, reviewKind}: {onReplace?: () => void; reviewKind?: ArtworkReviewKind; artwork: ExhibitionArtwork; exhibition: Exhibition; teacher: boolean; studentId?: string; students: ExhibitionStudent[]; onClose: () => void; onChange: () => Promise<void>}) {
  const t = useTranslations("exhibition"), locale = useLocale();
  const [comments, setComments] = useState<ExhibitionComment[]>([]), [commentLoading, setCommentLoading] = useState(true);
  const [text, setText] = useState(""), [feedback, setFeedback] = useState(artwork.feedback || ""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [editTitle, setEditTitle] = useState(artwork.title), [editDescription, setEditDescription] = useState(artwork.description), [editStudentId, setEditStudentId] = useState(artwork.studentId || "");
  const [editArtistName,setEditArtistName]=useState(artwork.artistName||artwork.studentName||""),[editArtworkDate,setEditArtworkDate]=useState(artwork.artworkDate||artworkToday(new Date(artwork.createdAt)));
  const base = `/api/exhibitions/${exhibition.id}/artworks/${artwork.id}`;
  const canInteract = exhibition.status === "open" && artwork.status === "approved";
  const reloadComments = useCallback(async () => {setCommentLoading(true); try {const result = await request<{comments: ExhibitionComment[]}>(`${base}/comments`); setComments(result.comments);} catch {setError(t("error"));} finally {setCommentLoading(false);}}, [base, t]);
  useEffect(() => {void reloadComments();}, [reloadComments]);
  const action = async (perform: () => Promise<unknown>, message: string) => {if (busy) return; setBusy(true); setError(""); setNotice(""); try {await perform(); await onChange(); setNotice(message);} catch {setError(t("error"));} finally {setBusy(false);}};
  const review = (status: "approved" | "revision") => {void action(() => request(base, {method: "PATCH", body: JSON.stringify({status, feedback: feedback.trim()})}), t(status === "approved" ? "approvedNotice" : "revisionNotice"));};
  const photoBack = () => void action(async () => {const result = await request<{items: {ok: boolean}[]}>(`/api/photo-tidy/${exhibition.classId}/restore`, {method: "POST", body: JSON.stringify({keys: [`${exhibition.id}:${artwork.id}`]})}); if (!result.items[0]?.ok) throw new Error("restore");}, t("tidyBackDone"));
  const react = (kind: ArtReaction) => void action(() => request(`${base}/reaction`, {method: "POST", body: JSON.stringify({kind})}), t("reacted"));
  const comment = async (event: FormEvent) => {event.preventDefault(); if (!text.trim() || busy) return; await action(async () => {await request(`${base}/comments`, {method: "POST", body: JSON.stringify({text: text.trim()})}); setText(""); await reloadComments();}, t(teacher ? "teacherCommentSent" : "commentSent"));};
  const moderate = (id: string, status: "approved" | "hidden") => void action(async () => {await request(`${base}/comments/${id}`, {method: "PATCH", body: JSON.stringify({status})}); await reloadComments();}, t("saved"));
  return <Dialog title={artwork.title} onClose={onClose} busy={busy} wide><div className="ex-art-detail"><div className="ex-detail-image"><ArtworkImage artwork={artwork} full/>{artwork.audioUrl && <div className="ex-artwork-audio"><span>{t("artworkAudio")}</span><audio src={artwork.audioUrl} controls preload="none" aria-label={artwork.audioFileName || artwork.title}/></div>}</div><div className="ex-detail-info"><div className="ex-artist-line"><span><Palette size={17}/>{artwork.artistName || artwork.studentName || t("unnamedArtist")}</span><span className={`ex-status ex-status-${artwork.status}`}>{t(artwork.status)}</span></div>{teacher && artwork.status === "approved" && exhibition.status !== "draft" && <DrawerButton classId={exhibition.classId} keys={[`${exhibition.id}:${artwork.id}`]} en={locale === "en"} className="ex-button"/>}{teacher && (artwork.tidied || artwork.tidyCheck) && <div className="ex-tidied"><ScanLine size={17}/><span>{t(artwork.tidied && !artwork.tidyCheck ? "tidied" : "tidyCheck")}</span>{artwork.tidied && <button type="button" className="ex-button" disabled={busy} onClick={photoBack}><Undo2 size={16}/>{t("tidyBack")}</button>}{artwork.status === "approved" && exhibition.status !== "draft" && <Link className="ex-button" href={`/teacher/books/photos?class=${encodeURIComponent(exhibition.classId)}`}><ScanLine size={16}/>{t("tidyPhotos")}</Link>}</div>}{artwork.description && <div className="ex-artist-words"><h3>{t("artistWords")}</h3><p>{artwork.description}</p></div>}<ArtworkExtensions reviewKind={reviewKind} endpoint={`/api/artwork-modules/exhibition/${exhibition.id}/${artwork.id}`} options={exhibition.artworkModules} title={artwork.title} artist={artwork.artistName||artwork.studentName} en={locale==='en'} getPublicLink={teacher?async()=>{if(!exhibition.publicSharingEnabled||exhibition.status==='draft'||artwork.status!=='approved')throw new Error(locale==='en'?'Approve the artwork and enable exhibition QR sharing first.':'작품을 승인하고 전시실의 QR 관람 허용을 켜 주세요.');const share=await request<{path:string}>(`/api/exhibitions/${exhibition.id}/share`);return new URL(share.path+'?artwork='+encodeURIComponent(artwork.id),location.origin).href;}:undefined}/>{!teacher && onReplace && !artwork.fromHomework && artwork.studentId && artwork.studentId === studentId && exhibition.allowStudentUploads && exhibition.status === "open" && <div className="ex-replace-own"><button type="button" className="ex-button" onClick={onReplace}><ImagePlus size={17}/>{t("replacePhoto")}</button><small>{t("replaceOwnHint")}</small></div>}{!teacher && artwork.studentId && artwork.studentId === studentId && exhibition.allowStudentUploads && exhibition.status === "open" && <details className="ex-edit-artwork"><summary>{t("editOwnText")}<ChevronDown size={16}/></summary><form onSubmit={event => {event.preventDefault(); void action(() => request(base, {method: "PATCH", body: JSON.stringify({title: editTitle.trim(), description: editDescription.trim()})}), t("editOwnSaved"));}}><label>{t("artworkTitle")}<input required maxLength={120} value={editTitle} onChange={event => setEditTitle(event.target.value)} disabled={busy}/></label><label>{t("artistWords")}<textarea rows={3} maxLength={2000} value={editDescription} onChange={event => setEditDescription(event.target.value)} disabled={busy}/></label><small>{t("editOwnHint")}</small><button className="ex-button" disabled={busy || !editTitle.trim() || (editTitle.trim() === artwork.title && editDescription.trim() === (artwork.description || ""))}>{t("save")}</button></form></details>}{artwork.feedback && <div className="ex-feedback"><h3><Mail size={16}/>{t("teacherFeedback")}</h3><p>{artwork.feedback}</p></div>}{teacher && <details className="ex-edit-artwork"><summary>{t("editArtwork")}<ChevronDown size={16}/></summary><form onSubmit={event => {event.preventDefault(); void action(() => request(base, {method: "PATCH", body: JSON.stringify({title: editTitle.trim(), description: editDescription.trim(), studentId: editStudentId, artistName:editArtistName, artworkDate:editArtworkDate})}), t("saved"));}}><label>{t("artworkDate")}<input type="date" required value={editArtworkDate} onChange={event=>setEditArtworkDate(event.target.value)} disabled={busy}/></label><label>{t("artistName")}<input maxLength={50} value={editArtistName} onChange={event=>setEditArtistName(event.target.value)} disabled={busy}/></label><label>{t("artworkTitle")}<input required maxLength={120} value={editTitle} onChange={event => setEditTitle(event.target.value)} disabled={busy}/></label><label>{t("artistWords")}<textarea rows={3} maxLength={2000} value={editDescription} onChange={event => setEditDescription(event.target.value)} disabled={busy}/></label><label>{t("artist")}<select value={editStudentId} onChange={event => setEditStudentId(event.target.value)} disabled={busy}><option value="">{t("chooseArtist")}</option>{students.map(student => <option key={student.id} value={student.id}>{student.name}</option>)}</select></label><button className="ex-button" disabled={busy || !editTitle.trim()}>{t("save")}</button></form></details>}{teacher && <div className="ex-review"><h3>{t("review")}</h3><p>{t("reviewHint")}</p><label className="ex-visually-hidden" htmlFor="ex-review-feedback">{t("teacherFeedback")}</label><textarea id="ex-review-feedback" rows={3} maxLength={1000} value={feedback} placeholder={t("feedbackPlaceholder")} onChange={event => setFeedback(event.target.value)} disabled={busy}/><VoiceButton value={feedback} onChange={value => setFeedback(value.slice(0, 1000))} disabled={busy}/><div><button className="ex-button ex-primary" onClick={() => review("approved")} disabled={busy}><CheckCircle2 size={17}/>{t("approve")}</button><button className="ex-button" onClick={() => review("revision")} disabled={busy}>{t("requestRevision")}</button></div></div>}{artwork.reactionCounts && <div className="ex-private-reactions"><h3><Heart size={15}/>{t("receivedReactions")}</h3><p>{t("privateReactionsHint")}</p><div>{[...reactionKinds, ...(artwork.reactionCounts.idea ? ["idea" as const] : [])].map(kind => <span key={kind}>{t(kind)} <strong>{artwork.reactionCounts?.[kind] || 0}</strong></span>)}</div></div>}{canInteract && !teacher && artwork.studentId !== studentId && <div className="ex-reactions"><h3>{t("reactionTitle")}</h3><div>{reactionKinds.map(kind => {const Icon = reactionIcons[kind]; return <button key={kind} aria-pressed={artwork.ownReaction === kind} disabled={busy} onClick={() => react(kind)}><Icon size={19}/>{t(kind)}</button>;})}</div></div>}{notice && <p className="ex-inline-notice" role="status"><CheckCircle2 size={16}/>{notice}</p>}{error && <p className="ex-form-error" role="alert">{error}</p>}<LegacyArtworkComments reviewing={reviewKind==='legacy-comment'} compact={exhibition.artworkModules?.guestbook.enabled===true} en={locale==='en'}><h3><Mail size={17}/>{t("comments")}</h3>{!exhibition.commentsEnabled && !teacher ? <p className="ex-form-hint">{t("commentsOff")}</p> : <>{commentLoading ? <div className="ex-comment-loading" role="status"><LoaderCircle className="spin" size={18}/></div> : !comments.length ? <p className="ex-form-hint">{t("noComments")}</p> : <div className="ex-comment-list">{comments.map(item => <article className={`ex-comment ex-comment-${item.status}`} key={item.id}><div><strong>{item.authorRole === "teacher" ? t("teacher") : item.authorName}</strong><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString(locale === "ko" ? "ko-KR" : "en-US", {timeZone: "Asia/Seoul", month: "short", day: "numeric"})}</time></div><p>{item.text}</p>{item.status !== "approved" && <small>{t(item.status === "pending" ? "commentPending" : "commentHidden")}</small>}{teacher && <footer>{item.status !== "approved" && <button disabled={busy} onClick={() => moderate(item.id, "approved")}><Check size={14}/>{t("approveComment")}</button>}{item.status !== "hidden" && <button disabled={busy} onClick={() => moderate(item.id, "hidden")}>{t("hideComment")}</button>}</footer>}</article>)}</div>}{canInteract && exhibition.commentsEnabled && <form onSubmit={comment}><label className="ex-visually-hidden" htmlFor="ex-comment-text">{t("comments")}</label><textarea id="ex-comment-text" value={text} rows={3} maxLength={500} placeholder={t("commentPlaceholder")} disabled={busy} onChange={event => setText(event.target.value)}/><div className="ex-comment-actions"><button type="button" className="ex-text-button" disabled={busy} onClick={() => setText(t("commentStarter"))}>{t("commentHelp")}</button><button className="ex-button ex-primary" disabled={busy || !text.trim()}><Send size={16}/>{t("sendComment")}</button></div></form>}</>}</LegacyArtworkComments></div></div></Dialog>;
}

function LegacyArtworkComments({compact,en,reviewing,children}:{compact:boolean;en:boolean;reviewing:boolean;children:ReactNode}){
  const root=useRef<HTMLDivElement>(null), [open,setOpen]=useState(reviewing);
  useEffect(()=>{if(!reviewing)return;setOpen(true);const frame=requestAnimationFrame(()=>{root.current?.scrollIntoView({block:'start'});root.current?.focus({preventScroll:true});});return()=>cancelAnimationFrame(frame);},[reviewing]);
  return <div ref={root} tabIndex={-1}>{compact?<details className="ex-comments" open={open} onToggle={event=>setOpen(event.currentTarget.open)}><summary>{en?'Earlier class reflections':'기존 학급 감상 편지'}</summary>{children}</details>:<section className="ex-comments">{children}</section>}</div>;
}
