import { expect } from 'chai'

import { ConfigError } from '../../src/core/errors.js'
import {
  formatRepoDisplay,
  formatRepoUrl,
  parseGitHubUrl,
} from '../../src/github/url-parser.js'

describe('GitHub URL Parser', () => {
  describe('parseGitHubUrl', () => {
    describe('HTTPS URLs', () => {
      it('parses standard HTTPS URL', () => {
        const result = parseGitHubUrl('https://github.com/owner/repo')
        expect(result.host).to.equal('github.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })

      it('parses HTTPS URL with .git suffix', () => {
        const result = parseGitHubUrl('https://github.com/owner/repo.git')
        expect(result.host).to.equal('github.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })

      it('parses HTTP URL', () => {
        const result = parseGitHubUrl('http://github.com/owner/repo')
        expect(result.host).to.equal('github.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })

      it('parses GitHub Enterprise URL', () => {
        const result = parseGitHubUrl('https://github.enterprise.com/owner/repo')
        expect(result.host).to.equal('github.enterprise.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })
    })

    describe('SSH URLs', () => {
      it('parses SSH URL', () => {
        const result = parseGitHubUrl('git@github.com:owner/repo.git')
        expect(result.host).to.equal('github.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })

      it('parses SSH URL without .git suffix', () => {
        const result = parseGitHubUrl('git@github.com:owner/repo')
        expect(result.host).to.equal('github.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })

      it('parses GitHub Enterprise SSH URL', () => {
        const result = parseGitHubUrl('git@github.enterprise.com:owner/repo.git')
        expect(result.host).to.equal('github.enterprise.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })
    })

    describe('Short form URLs', () => {
      it('parses owner/repo format', () => {
        const result = parseGitHubUrl('owner/repo')
        expect(result.host).to.equal('github.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })

      it('parses domain/owner/repo format', () => {
        const result = parseGitHubUrl('github.com/owner/repo')
        expect(result.host).to.equal('github.com')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })
    })

    describe('Edge cases', () => {
      it('trims whitespace from URL', () => {
        const result = parseGitHubUrl('  owner/repo  ')
        expect(result.owner).to.equal('owner')
        expect(result.repo).to.equal('repo')
      })

      it('handles repo names with hyphens', () => {
        const result = parseGitHubUrl('owner/my-repo-name')
        expect(result.repo).to.equal('my-repo-name')
      })

      it('handles owner names with hyphens', () => {
        const result = parseGitHubUrl('my-org/repo')
        expect(result.owner).to.equal('my-org')
      })

      it('handles repo names with underscores', () => {
        const result = parseGitHubUrl('owner/my_repo')
        expect(result.repo).to.equal('my_repo')
      })
    })

    describe('Invalid URLs', () => {
      it('throws ConfigError for empty URL', () => {
        expect(() => parseGitHubUrl('')).to.throw(ConfigError)
        expect(() => parseGitHubUrl('   ')).to.throw(ConfigError)
      })

      it('throws ConfigError for invalid format', () => {
        expect(() => parseGitHubUrl('invalid')).to.throw(ConfigError)
        expect(() => parseGitHubUrl('not a url')).to.throw(ConfigError)
      })

      it('error includes helpful hint', () => {
        try {
          parseGitHubUrl('invalid')
        } catch (error) {
          expect(error).to.be.instanceOf(ConfigError)
          expect((error as ConfigError).hint).to.include('owner/repo')
        }
      })
    })
  })

  describe('formatRepoDisplay', () => {
    it('formats repository as owner/repo', () => {
      const result = formatRepoDisplay({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })
      expect(result).to.equal('test-owner/test-repo')
    })
  })

  describe('formatRepoUrl', () => {
    it('formats repository as full HTTPS URL', () => {
      const result = formatRepoUrl({
        host: 'github.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })
      expect(result).to.equal('https://github.com/test-owner/test-repo')
    })

    it('uses custom host in URL', () => {
      const result = formatRepoUrl({
        host: 'github.enterprise.com',
        owner: 'test-owner',
        repo: 'test-repo',
      })
      expect(result).to.equal('https://github.enterprise.com/test-owner/test-repo')
    })
  })
})
