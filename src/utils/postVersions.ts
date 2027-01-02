/** The parts of a post that AI can change, and that an approval covers. */
export interface Version {
  caption: string;
  hashtags: string;
  imageId: string | null;
  videoId: string | null;
}
export const versionOf = ({ caption, hashtags, imageId, videoId }: Version): Version => ({ caption, hashtags, imageId, videoId });
export const sameVersion = (a: Version, b: Version) => a.caption === b.caption && a.hashtags === b.hashtags && a.imageId === b.imageId && a.videoId === b.videoId;
