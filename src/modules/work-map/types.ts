/** One condition in words a teacher would use. Every part that is given must hold; an empty condition is refused. */
export type WorkCondition = {
  /** All of these must be found in the title, the topic, the room or a hashtag. */
  words?: string[];
  /** At least one of these must be found there ("수학이나 과학"). */
  any?: string[];
  made?: 'homework' | 'exhibition' | 'added';
  kind?: 'photo' | 'video';
  hasText?: boolean;
  from?: string; to?: string;
  /** Roster numbers; 0 stands for works without a child. */
  students?: number[];
};
/** `key` is the class book's work key, `topic` its topic key, so a result can go straight into the book's choices. */
export type FoundWork = {key: string; topic: string; topicTitle: string; room: string; title: string; made: 'homework' | 'exhibition' | 'added'; kind: 'photo' | 'video'; date: string; studentId: string; number: number};
/** A work as the teacher's own list shows it. */
export type ListedWork = FoundWork & {who: string; hasText: boolean; hasSound: boolean; tags: string[]};
/** Whether the map holds everything the originals hold. `behind` works are missing from the map or older than their original. */
export type MapState = {complete: boolean; originals: number; behind: number};
export type Found = {works: FoundWork[]; total: number; map: MapState};
/** What Berry is told: numbers and a few titles, never the list. The size does not grow with the number of works. */
export type FoundSummary = {works: number; topics: number; of: number; titles: string[]; moreTopics: number; complete: boolean; behind: number};
