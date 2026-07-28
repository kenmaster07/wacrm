import { describe, it, expect } from 'vitest'
import { computeSendSchedule } from './launch'

describe('computeSendSchedule', () => {
  it('spaces recipients between delayMinSeconds and delayMaxSeconds', () => {
    const start = new Date('2026-06-01T10:00:00.000Z')
    const times = computeSendSchedule(
      5,
      { delayMinSeconds: 30, delayMaxSeconds: 90, dailyLimit: 0 },
      start,
    )
    expect(times).toHaveLength(5)
    expect(times[0].getTime()).toBe(start.getTime())
    for (let i = 1; i < times.length; i++) {
      const gapSeconds = (times[i].getTime() - times[i - 1].getTime()) / 1000
      expect(gapSeconds).toBeGreaterThanOrEqual(30)
      expect(gapSeconds).toBeLessThanOrEqual(90)
    }
  })

  it('clamps the first send into the window when starting before it', () => {
    const start = new Date('2026-06-01T05:00:00.000Z') // 05:00 UTC, before 09:00 window
    const times = computeSendSchedule(
      1,
      { delayMinSeconds: 30, delayMaxSeconds: 30, dailyLimit: 0, sendWindowStart: '09:00', sendWindowEnd: '18:00' },
      start,
    )
    expect(times[0].getUTCHours()).toBe(9)
    expect(times[0].getUTCMinutes()).toBe(0)
  })

  it('pushes a send after the window to the next day start', () => {
    const start = new Date('2026-06-01T19:00:00.000Z') // after 18:00 window end
    const times = computeSendSchedule(
      1,
      { delayMinSeconds: 30, delayMaxSeconds: 30, dailyLimit: 0, sendWindowStart: '09:00', sendWindowEnd: '18:00' },
      start,
    )
    expect(times[0].getUTCDate()).toBe(2)
    expect(times[0].getUTCHours()).toBe(9)
  })

  it('rolls over to the next day once the daily limit is hit', () => {
    const start = new Date('2026-06-01T09:00:00.000Z')
    const times = computeSendSchedule(
      3,
      {
        delayMinSeconds: 1,
        delayMaxSeconds: 1,
        dailyLimit: 2,
        sendWindowStart: '09:00',
        sendWindowEnd: '18:00',
      },
      start,
    )
    expect(times[0].getUTCDate()).toBe(1)
    expect(times[1].getUTCDate()).toBe(1)
    expect(times[2].getUTCDate()).toBe(2)
    expect(times[2].getUTCHours()).toBe(9)
  })

  it('returns an empty array for zero recipients', () => {
    expect(computeSendSchedule(0, { delayMinSeconds: 30, delayMaxSeconds: 90, dailyLimit: 0 })).toEqual([])
  })
})
