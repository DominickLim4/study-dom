import { describe, expect, it } from 'vitest'
import {
  isRunning,
  isTimerChoice,
  pauseTimer,
  resumeTimer,
  secondsShown,
  shareLeft,
  startTimer,
  timeLeft,
} from './timer'

describe('card timer', () => {
  it('counts down from the start and stops at zero', () => {
    const timer = startTimer(10, 1000)
    expect(timeLeft(timer, 1000)).toBe(10_000)
    expect(secondsShown(timer, 1000)).toBe(10)
    expect(secondsShown(timer, 10_500)).toBe(1)
    expect(timeLeft(timer, 20_000)).toBe(0)
    expect(shareLeft(timer, 6000)).toBe(0.5)
  })

  it('does not count while paused, and resumes where it stopped', () => {
    let timer = startTimer(20, 0)
    timer = pauseTimer(timer, 5000)
    expect(isRunning(timer)).toBe(false)
    expect(timeLeft(timer, 60_000)).toBe(15_000)
    expect(pauseTimer(timer, 70_000)).toBe(timer)
    timer = resumeTimer(timer, 60_000)
    expect(isRunning(timer)).toBe(true)
    expect(resumeTimer(timer, 61_000)).toBe(timer)
    expect(timeLeft(timer, 65_000)).toBe(10_000)
  })

  it('does not resume a timer that ran out', () => {
    const out = pauseTimer(startTimer(10, 0), 30_000)
    expect(timeLeft(out, 30_000)).toBe(0)
    expect(resumeTimer(out, 31_000)).toBe(out)
  })

  it('knows its choices', () => {
    expect(isTimerChoice(20)).toBe(true)
    expect(isTimerChoice(15)).toBe(false)
    expect(shareLeft({ duration: 0, left: 0, since: null }, 0)).toBe(0)
  })
})
