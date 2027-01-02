import type {Level} from './flat';

/** 사진을 색칠 도안으로 다시 그리는 AI에게 보내는 말. 사진 속 글자·이름은 옮기지 않는다. */
const AREAS: Record<Level, string> = {
  easy: 'Keep it very simple for a 7-year-old: bold 7px outlines and only 40 to 80 large closed areas. Merge small things into big shapes, turn foliage, crowds and texture into a few rounded clumps, and leave the sky or floor as large open areas.',
  normal: 'Aim for a 9-year-old: clear 5px outlines and roughly 150 to 300 closed areas. Draw the main subject with its real features, and simplify foliage, water and ground into tidy repeated shapes that are each easy to tap with a finger.',
  fine: 'Aim for a 12-year-old who likes detail: crisp 4px outlines and roughly 400 to 700 closed areas. Show patterns, leaves, tiles and stones as separate closed shapes, none of them tiny.',
};
export const linePrompt = (level: Level) => [
  'Redraw this photo as one page of a printed colouring book for elementary school pupils.',
  'Keep the same scene, framing, poses and proportions so the pupils recognise their own photo. Keep people friendly and respectful, with simple clear eyes, nose and mouth.',
  'Pure black ink outlines on a pure white page. Every outline is continuous and joins the next one, so that each area is fully closed and can be filled with a single colour.',
  AREAS[level],
  'No colour, no grey, no shading, no hatching, no stippling, no solid black areas, no double or sketchy lines. Outline dark things instead of filling them.',
  'Fill the whole page to its edges without a frame, border or margin. Leave out all lettering, numbers, logos and watermarks: where the photo has writing, draw an empty surface.',
].join('\n');
