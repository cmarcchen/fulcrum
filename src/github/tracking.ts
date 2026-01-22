/**
 * Confidence tracking module
 * Tracks confidence accuracy over time via GitHub PRs and labels
 */

import type { Octokit } from '@octokit/rest'

import { getLogger } from '../core/logger.js'

const logger = getLogger()

/**
 * Confidence label names
 */
export const CONFIDENCE_LABELS = {
  fail: 'fulcrum:fail',
  pass: 'fulcrum:pass',
} as const

/**
 * PR state for tracking
 */
export type PRState = 'closed' | 'merged' | 'open'

/**
 * Tracked PR data
 */
export interface TrackedPR {
  confidence: 'FAIL' | 'PASS'
  merged: boolean
  number: number
  state: PRState
  title: string
  url: string
}

/**
 * Confidence tracking summary
 */
export interface TrackingSummary {
  accuracy: null | number
  failCount: number
  mergedCount: number
  passCount: number
  prs: TrackedPR[]
  totalCount: number
}

/**
 * Options for getting tracking data
 */
export interface TrackingOptions {
  client: Octokit
  host?: string
  owner: string
  repo: string
}

/**
 * Get all PRs created by Fulcrum with confidence labels
 */
export async function getTrackedPRs(options: TrackingOptions): Promise<TrackedPR[]> {
  const { client, owner, repo } = options

  logger.debug({ owner, repo }, 'Fetching tracked PRs')

  const prs: TrackedPR[] = []

  // Fetch PRs with fulcrum:pass label
  const passLabelPRs = await fetchPRsWithLabel(client, owner, repo, CONFIDENCE_LABELS.pass)
  for (const pr of passLabelPRs) {
    prs.push({
      confidence: 'PASS',
      merged: pr.mergedAt !== null,
      number: pr.number,
      state: getPRState(pr),
      title: pr.title,
      url: pr.htmlUrl,
    })
  }

  // Fetch PRs with fulcrum:fail label
  const failLabelPRs = await fetchPRsWithLabel(client, owner, repo, CONFIDENCE_LABELS.fail)
  for (const pr of failLabelPRs) {
    // Avoid duplicates if PR somehow has both labels
    const isDuplicate = prs.some((p) => p.number === pr.number)
    if (!isDuplicate) {
      prs.push({
        confidence: 'FAIL',
        merged: pr.mergedAt !== null,
        number: pr.number,
        state: getPRState(pr),
        title: pr.title,
        url: pr.htmlUrl,
      })
    }
  }

  logger.info({ count: prs.length }, 'Fetched tracked PRs')

  return prs
}

/**
 * Fetch PRs with a specific label
 */
async function fetchPRsWithLabel(
  client: Octokit,
  owner: string,
  repo: string,
  label: string
): Promise<Array<{ htmlUrl: string; mergedAt: null | string; number: number; state: string; title: string }>> {
  try {
    // Use search API to find PRs with label
    const { data } = await client.search.issuesAndPullRequests({
      per_page: 100, // eslint-disable-line camelcase
      q: `repo:${owner}/${repo} is:pr label:"${label}"`,
    })

    return data.items.map((item) => ({
      htmlUrl: item.html_url,
      mergedAt: item.pull_request?.merged_at ?? null,
      number: item.number,
      state: item.state,
      title: item.title,
    }))
  } catch (error) {
    logger.warn({ error, label }, 'Failed to fetch PRs with label')
    return []
  }
}

/**
 * Get PR state from API response
 */
function getPRState(pr: { mergedAt: null | string; state: string }): PRState {
  if (pr.mergedAt) {
    return 'merged'
  }

  return pr.state === 'closed' ? 'closed' : 'open'
}

/**
 * Calculate tracking summary from PR data
 */
export function calculateSummary(prs: TrackedPR[]): TrackingSummary {
  const passCount = prs.filter((pr) => pr.confidence === 'PASS').length
  const failCount = prs.filter((pr) => pr.confidence === 'FAIL').length
  const mergedCount = prs.filter((pr) => pr.merged).length
  const totalCount = prs.length

  // Calculate accuracy based on merged PRs
  // PASS that merged = correct, FAIL that didn't merge = correct
  let correctPredictions = 0
  let totalPredictions = 0

  for (const pr of prs) {
    // Only count closed/merged PRs for accuracy
    if (pr.state === 'merged' || pr.state === 'closed') {
      totalPredictions++
      if (pr.confidence === 'PASS' && pr.merged) {
        correctPredictions++
      } else if (pr.confidence === 'FAIL' && !pr.merged) {
        correctPredictions++
      }
    }
  }

  const accuracy = totalPredictions > 0 ? correctPredictions / totalPredictions : null

  return {
    accuracy,
    failCount,
    mergedCount,
    passCount,
    prs,
    totalCount,
  }
}

/**
 * Get confidence tracking summary
 */
export async function getTrackingSummary(options: TrackingOptions): Promise<TrackingSummary> {
  const prs = await getTrackedPRs(options)
  const summary = calculateSummary(prs)

  logger.info(
    {
      accuracy: summary.accuracy === null ? 'N/A' : `${Math.round(summary.accuracy * 100)}%`,
      failCount: summary.failCount,
      mergedCount: summary.mergedCount,
      passCount: summary.passCount,
      totalCount: summary.totalCount,
    },
    'Calculated tracking summary'
  )

  return summary
}

/**
 * Format tracking summary for display
 */
export function formatTrackingSummary(summary: TrackingSummary): string {
  const lines = [
    '## Confidence Tracking Summary',
    '',
    `**Total PRs:** ${summary.totalCount}`,
    `**PASS:** ${summary.passCount}`,
    `**FAIL:** ${summary.failCount}`,
    `**Merged:** ${summary.mergedCount}`,
    '',
  ]

  if (summary.accuracy === null) {
    lines.push('**Accuracy:** Not enough data (requires closed/merged PRs)')
  } else {
    lines.push(`**Accuracy:** ${Math.round(summary.accuracy * 100)}%`)
  }

  return lines.join('\n')
}
