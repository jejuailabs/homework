/** Shared API contract: each class is a building, and exhibitions are rooms inside it. */
import type {ArtworkModuleOptions} from '@/modules/artwork-extensions/types';
import type {WorldCompanion} from './whiteknee-world-model';
export type ExhibitionStatus = 'draft' | 'open' | 'closed';
/** cozy/forest/sky/ocean are the classic room; earth/moon/saturn open the space-mode 3D museum;
 * coral/kelp/abyss/lagoon open the ocean-mode 3D museum; wall-* are one-wall rooms of the stone museum. */
export type ExhibitionTheme = 'stone' | 'wall-classic' | 'wall-white' | 'wall-hanok' | 'wall-dark' | 'wall-dolsum' | 'cozy' | 'forest' | 'sky' | 'ocean' | 'earth' | 'moon' | 'saturn' | 'coral' | 'kelp' | 'abyss' | 'lagoon';
export type ClassicExhibitionTheme = 'cozy' | 'forest' | 'sky' | 'ocean';
export type ArtworkStatus = 'pending' | 'approved' | 'revision';
export type CommentStatus = 'pending' | 'approved' | 'hidden';
/** Students pick one of music/colors/story. 'idea' stays only so older saved reactions keep counting. */
export type ArtReaction = 'music' | 'colors' | 'story' | 'idea';
export type ArtReactionCounts = Record<ArtReaction, number>;

export type Exhibition = {
  id: string; title: string; description: string; classId: string; className: string;
  grade: string; year: number; theme: ExhibitionTheme;
  ownerUid: string; status: ExhibitionStatus; commentsEnabled: boolean;
  allowStudentUploads?: boolean; publicSharingEnabled?: boolean;
  artworkModules?: ArtworkModuleOptions;
  /** Set when a homework room created this exhibition and feeds it students' photos and videos. */
  linkedAssignmentId?: string;
  /** Homework rooms the teacher pointed at this existing room later on. */
  linkedAssignmentIds?: string[];
  /** Topic hashtags (no '#'): made automatically from the title, editable by the teacher. */
  tags?: string[]; tagsEdited?: boolean;
  artworkCount: number; approvedCount: number; createdAt: string; updatedAt: string;
};
export type ExhibitionStudent = {
  id: string; name: string; number: number; character: string; xp: number;
};
export type ExhibitionClass = { id: string; name: string; grade: string; studentCount: number; year?: number };
export type ExhibitionProfile = ExhibitionStudent & { classId: string; className: string; companion?: WorldCompanion | null };
export type ExhibitionArtwork = {
  id: string; exhibitionId: string; studentId: string; studentName: string; studentNumber: number;
  title: string; description: string; status: ArtworkStatus; feedback: string;
  artistName?: string; artworkDate?: string;
  width: number; height: number; url: string; thumbnailUrl: string;
  /** Homework videos synced into the room play from here; url and thumbnailUrl are the poster. */
  videoUrl?: string;
  /** A sound file uploaded with the photo (separate from the docent recording). */
  audioUrl?: string; audioFileName?: string;
  /** A copy of handed-in homework: it follows the homework, so an upload here never replaces it. */
  fromHomework?: boolean;
  /** The photo was straightened after the upload; the one that was sent is kept. `tidying`: this is happening right now. */
  tidied?: boolean; tidying?: boolean;
  /** Teachers only: the edge of the sheet was not clear, so the photo was left uncut. */
  tidyCheck?: boolean;
  createdAt: string; reviewedAt: string | null; ownReaction?: ArtReaction;
  /** Only the author and owning teacher receive this private encouragement summary. */
  reactionCounts?: ArtReactionCounts;
};
export type ExhibitionComment = {
  id: string; text: string; authorName: string; authorRole: 'teacher' | 'student';
  isOwn: boolean; status: CommentStatus; createdAt: string;
};
export type ExhibitionPassport = {
  /** Once per exhibition, regardless of number of works or re-approvals. */
  artist: boolean; thoughtfulComment: boolean; stamps: number;
};
export type ExhibitionStorageUsage = { usedBytes: number; reservedBytes: number; limitBytes: number };
export type ExhibitionListResponse = {
  exhibitions: Exhibition[]; classes?: ExhibitionClass[]; profile?: ExhibitionProfile;
  /** Bootstrap responses include the class used for the returned first page. */
  selectedClassId?: string | null;
  /** Role of the session verified by the list API, independent of the URL. */
  viewerRole: 'teacher' | 'student';
  viewerId: string;
  /** Listing is intentionally bounded; old exhibitions are kept in storage. */
  limit: number; hasMore: boolean; nextCursor: string | null; storageUsage?: ExhibitionStorageUsage;
  /** Teacher: their 전시관 (theme halls) with room counts. */
  halls?: {kind: ExhibitionTheme; count: number}[];
  /** Student: rooms they have opened, and rooms holding their own artwork. */
  visited?: string[]; mine?: string[];
};
export type ExhibitionDetailResponse = {
  exhibition: Exhibition; artworks: ExhibitionArtwork[]; students?: ExhibitionStudent[];
  passport?: ExhibitionPassport; artworkLimit: number;
};
