import { createServerFn } from '@tanstack/react-start'
import { findBlogPost, loadBlogPosts, loadChangelog } from './content'

// Route modules are part of the client graph. Keep Markdown imports behind the
// server boundary and send only the fields rendered by the requesting page.
export const getBlogIndex = createServerFn({ method: 'GET' }).handler(async () =>
  loadBlogPosts().map(({ slug, title, date, lang, summary, readingTime }) =>
    ({ slug, title, date, lang, summary, readingTime })),
)

export const getBlogPost = createServerFn({ method: 'GET' })
  .validator((slug: string) => {
    if (typeof slug !== 'string') throw new Error('Expected a blog slug')
    return slug
  })
  .handler(async ({ data: slug }) => findBlogPost(slug) ?? null)

export const getChangelog = createServerFn({ method: 'GET' }).handler(async () => loadChangelog())
