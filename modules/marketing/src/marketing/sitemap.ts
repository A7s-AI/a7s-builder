import type { SitemapEntry } from '../seo'
import { createdAtLeastV170 } from '../studio/site'
import { loadBlogPosts, loadPublicBlogSitemapEntries } from './content'

export function marketingSitemapEntries(): SitemapEntry[] {
  const publishedPosts = loadBlogPosts()
  const staticEntries: SitemapEntry[] = [
    { path: '/landing', changefreq: 'weekly', priority: '0.9' },
    { path: '/pricing', changefreq: 'weekly', priority: '0.8' },
    ...(!createdAtLeastV170 || publishedPosts.length > 0
      ? [{ path: '/blog', changefreq: 'weekly' as const, priority: '0.7' }]
      : []),
    { path: '/changelog', changefreq: 'weekly', priority: '0.6' },
    { path: '/waitlist', changefreq: 'monthly', priority: '0.6' },
  ]
  const blogEntries: SitemapEntry[] = publishedPosts.map(post => ({
    path: `/blog/${post.slug}`,
    lastmod: post.date,
    changefreq: 'monthly',
    priority: '0.6',
  }))
  return [...staticEntries, ...blogEntries]
}

export async function resolveMarketingSitemapEntries(env?: Record<string, unknown>): Promise<SitemapEntry[]> {
  const mergedPosts = await loadPublicBlogSitemapEntries(env)
  const baseEntries = marketingSitemapEntries().filter(entry => !entry.path.startsWith('/blog'))
  if (!createdAtLeastV170 || mergedPosts.length > 0) {
    const blogIndexEntry: SitemapEntry = { path: '/blog', changefreq: 'weekly', priority: '0.7' }
    const pricingIdx = baseEntries.findIndex(entry => entry.path === '/pricing')
    if (pricingIdx >= 0) {
      baseEntries.splice(pricingIdx + 1, 0, blogIndexEntry)
    } else {
      baseEntries.push(blogIndexEntry)
    }
  }
  return [...baseEntries, ...mergedPosts]
}
