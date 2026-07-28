import { describe, it, expect } from 'vitest'
import { computeLeadScore } from './score'

describe('computeLeadScore', () => {
  it('scores a brand-new contact with no activity at 0', () => {
    expect(
      computeLeadScore({
        messageCount: 0,
        daysSinceLastMessage: null,
        dealStatus: null,
        dealQualified: false,
        tagCount: 0,
      }),
    ).toBe(0)
  })

  it('scores a won deal higher than an open one, all else equal', () => {
    const base = { messageCount: 5, daysSinceLastMessage: 1, tagCount: 0 }
    const won = computeLeadScore({ ...base, dealStatus: 'won', dealQualified: false })
    const open = computeLeadScore({ ...base, dealStatus: 'open', dealQualified: false })
    expect(won).toBeGreaterThan(open)
  })

  it('scores a qualified open deal higher than an unqualified one', () => {
    const base = { messageCount: 5, daysSinceLastMessage: 1, dealStatus: 'open' as const }
    const qualified = computeLeadScore({ ...base, dealQualified: true, tagCount: 0 })
    const unqualified = computeLeadScore({ ...base, dealQualified: false, tagCount: 0 })
    expect(qualified).toBeGreaterThan(unqualified)
  })

  it('decays recency to 0 past the 30-day window', () => {
    const recent = computeLeadScore({
      messageCount: 1,
      daysSinceLastMessage: 0,
      dealStatus: null,
      dealQualified: false,
      tagCount: 0,
    })
    const stale = computeLeadScore({
      messageCount: 1,
      daysSinceLastMessage: 60,
      dealStatus: null,
      dealQualified: false,
      tagCount: 0,
    })
    expect(recent).toBeGreaterThan(stale)
  })

  it('never exceeds 100', () => {
    const score = computeLeadScore({
      messageCount: 10000,
      daysSinceLastMessage: 0,
      dealStatus: 'won',
      dealQualified: true,
      tagCount: 50,
    })
    expect(score).toBeLessThanOrEqual(100)
  })

  it('caps tag contribution at 15 points (3+ tags)', () => {
    const threeTags = computeLeadScore({
      messageCount: 0,
      daysSinceLastMessage: null,
      dealStatus: null,
      dealQualified: false,
      tagCount: 3,
    })
    const tenTags = computeLeadScore({
      messageCount: 0,
      daysSinceLastMessage: null,
      dealStatus: null,
      dealQualified: false,
      tagCount: 10,
    })
    expect(threeTags).toBe(15)
    expect(tenTags).toBe(15)
  })
})
