import { useSyncExternalStore } from 'react'
import {
  getChallengeHubRecentBets,
  subscribeChallengeHubFeed,
  type ChallengeHubBetFeedEntry,
} from '../../utils/challengeHubLiveFeed'

export function useChallengeHubRecentBets(): ChallengeHubBetFeedEntry[] {
  return useSyncExternalStore(subscribeChallengeHubFeed, getChallengeHubRecentBets, getChallengeHubRecentBets)
}
