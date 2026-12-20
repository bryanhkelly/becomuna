export interface StudyGroupPost {
  postId: string;
  authorName: string;
  isOwn: boolean;
  body: string;
  createdAt: string;
  hidden: boolean;
}

/**
 * Study group posts as thread messages. A hidden post keeps its place in the
 * board but never shows its text, whoever reads it.
 */
export function studyGroupPostMessages(posts: readonly StudyGroupPost[]): {
  id: string;
  authorName: string;
  isOwn: boolean;
  body: string;
  sentAt: string;
  hidden: boolean;
}[] {
  return posts.map((post) => ({
    id: post.postId,
    authorName: post.authorName,
    isOwn: post.isOwn,
    body: post.hidden ? 'Post hidden by a facilitator.' : post.body,
    sentAt: post.createdAt,
    hidden: post.hidden,
  }));
}
