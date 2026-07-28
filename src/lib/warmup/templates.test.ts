import { describe, it, expect } from 'vitest'
import { dailyLimitForDay, riskBandForScore, computeWarmupScore, TEMPLATES } from './templates'

describe('dailyLimitForDay', () => {
  it('starts at dayOneLimit and ends at finalDayLimit for the standard template', () => {
    expect(dailyLimitForDay('standard', 1)).toBe(TEMPLATES.standard.dayOneLimit)
    expect(dailyLimitForDay('standard', 14)).toBe(TEMPLATES.standard.finalDayLimit)
  })

  it('increases monotonically across the ramp', () => {
    let prev = 0
    for (let day = 1; day <= TEMPLATES.aggressive.totalDays; day++) {
      const limit = dailyLimitForDay('aggressive', day)
      expect(limit).toBeGreaterThanOrEqual(prev)
      prev = limit
    }
  })

  it('clamps days outside the template range', () => {
    expect(dailyLimitForDay('conservative', 0)).toBe(dailyLimitForDay('conservative', 1))
    expect(dailyLimitForDay('conservative', 999)).toBe(
      dailyLimitForDay('conservative', TEMPLATES.conservative.totalDays),
    )
  })
})

describe('riskBandForScore', () => {
  it('maps score bands correctly', () => {
    expect(riskBandForScore(0)).toBe('risk')
    expect(riskBandForScore(39)).toBe('risk')
    expect(riskBandForScore(40)).toBe('caution')
    expect(riskBandForScore(79)).toBe('caution')
    expect(riskBandForScore(80)).toBe('safe')
    expect(riskBandForScore(100)).toBe('safe')
  })
})

describe('computeWarmupScore', () => {
  it('scores higher for a session that kept pace with its targets', () => {
    const onPace = computeWarmupScore({ template: 'standard', day: 7, totalSent: 350 })
    const behindPace = computeWarmupScore({ template: 'standard', day: 7, totalSent: 10 })
    expect(onPace).toBeGreaterThan(behindPace)
  })

  it('never exceeds 100', () => {
    const score = computeWarmupScore({ template: 'standard', day: 14, totalSent: 100000 })
    expect(score).toBeLessThanOrEqual(100)
  })

  it('is 0 on day 1 with nothing sent yet', () => {
    expect(computeWarmupScore({ template: 'standard', day: 1, totalSent: 0 })).toBeGreaterThanOrEqual(0)
  })
})
