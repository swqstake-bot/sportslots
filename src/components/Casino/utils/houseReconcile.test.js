import { describe, expect, it } from 'vitest'
import { findPendingRowForHouseReconcile, settleHouseReconcileAmounts } from './houseReconcile'

const NOW = 1_000_000

function placeRow(id, betMinor, winMinor, ageMs) {
  return { id, source: 'placebet', betAmount: betMinor, winAmount: winMinor, addedAt: NOW - ageMs, currencyCode: 'usdc' }
}

function houseArgs(betMinor, multi) {
  return {
    betAmount: betMinor,
    parsedWin: Math.round(multi * betMinor),
    payoutMultiplier: multi,
    signature: `usdc|${betMinor}|${Math.round(multi * betMinor)}|0`,
    now: NOW,
    sessionStartAt: 0,
  }
}

describe('findPendingRowForHouseReconcile', () => {
  it('matches a 0.8× house bet to its own 2¢ row even though the row was rounded to 1.0×', () => {
    // Oldest open row is a 0× loss — FIFO used to pick it and paint the win onto it.
    const rows = [placeRow('loss', 2, 0, 3000), placeRow('win', 2, 2, 1000)]
    expect(findPendingRowForHouseReconcile(rows, houseArgs(2, 0.8))).toBe(1)
  })

  it('matches 1.2× and 1.8× on 2¢ to their rounded rows', () => {
    expect(findPendingRowForHouseReconcile([placeRow('l', 2, 0, 3000), placeRow('w', 2, 2, 500)], houseArgs(2, 1.2))).toBe(1)
    expect(findPendingRowForHouseReconcile([placeRow('l', 2, 0, 3000), placeRow('w', 2, 4, 500)], houseArgs(2, 1.8))).toBe(1)
  })

  it('does not pull a 0× loss onto a 1¢ win row when an exact loss row exists', () => {
    const rows = [placeRow('small', 2, 1, 3000), placeRow('loss', 2, 0, 1000)]
    expect(findPendingRowForHouseReconcile(rows, houseArgs(2, 0))).toBe(1)
  })
})

describe('settleHouseReconcileAmounts', () => {
  it('Stake Engine: keeps the RGS placeBet amounts even when the house bet carries a win', () => {
    expect(
      settleHouseReconcileAmounts({ stakeEngine: true, placeBet: 2, placeWin: 0, houseBet: 2, houseWin: 2, payoutMultiplier: 1 })
    ).toEqual({ bet: 2, win: 0, fromPlaceBet: true })
  })

  it('Stake Engine stopped bonus: takes the house settlement win', () => {
    const r = settleHouseReconcileAmounts({
      stakeEngine: true,
      wasStoppedBonus: true,
      placeBet: 2,
      placeWin: 0,
      houseBet: 2,
      houseWin: 500,
      payoutMultiplier: 250,
    })
    expect(r.win).toBe(500)
    expect(r.fromPlaceBet).toBe(false)
  })

  it('third-party slots keep the old house-first logic', () => {
    expect(settleHouseReconcileAmounts({ placeBet: 100, placeWin: 0, houseBet: 100, houseWin: 250 }).win).toBe(250)
  })
})

describe('autospin replay (2¢ Stake Engine, house settlement may arrive before its placeBet row)', () => {
  // Small wins dominate a low-stake session: 0.8× / 1.2× round to 2¢ and used to break the multi match.
  const multis = [0, 0, 0.8, 0, 1.2, 0, 0, 0.6, 1.8, 0, 0, 0.8, 0, 2.4, 0, 1.2, 0, 0, 0, 0.3]

  function replay(houseFirst) {
    const rows = []
    let t = 0
    const settle = (h) => {
      const idx = findPendingRowForHouseReconcile(rows, { ...houseArgs(2, h), now: NOW + t })
      if (idx < 0) return
      const row = rows[idx]
      const { bet, win } = settleHouseReconcileAmounts({
        stakeEngine: true,
        placeBet: row.betAmount,
        placeWin: row.winAmount,
        houseBet: 2,
        houseWin: Math.round(h * 2),
        payoutMultiplier: h,
      })
      rows[idx] = { ...row, betAmount: bet, winAmount: win, houseBetReconciled: true }
    }
    multis.forEach((m, i) => {
      t += 300
      const place = () => rows.push({ ...placeRow(`s${i}`, 2, Math.round(m * 2), 0), addedAt: NOW + t })
      if (houseFirst && i > 0) {
        settle(m)
        place()
      } else {
        place()
        settle(m)
      }
    })
    return rows
  }

  for (const houseFirst of [false, true]) {
    it(`totals stay equal to the RGS results (houseFirst=${houseFirst})`, () => {
      const rows = replay(houseFirst)
      const won = rows.reduce((s, r) => s + r.winAmount, 0)
      const wagered = rows.reduce((s, r) => s + r.betAmount, 0)
      const expectedWon = multis.reduce((s, m) => s + Math.round(m * 2), 0)
      expect(rows).toHaveLength(multis.length)
      expect(wagered).toBe(multis.length * 2)
      expect(won).toBe(expectedWon)
    })
  }
})
