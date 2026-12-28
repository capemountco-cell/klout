import Foundation
import Observation

struct OpenPage: Identifiable {
    let url: URL
    var id: URL { url }
}

@MainActor
@Observable
final class AppModel {
    enum Phase: Equatable { case loading, ready, failed(String) }

    private(set) var phase = Phase.loading
    private(set) var sites: [Site] = []
    /// nil means every site together.
    var siteID: UUID? { didSet { UserDefaults.standard.set(siteID?.uuidString, forKey: "site") } }
    var period: Period { didSet { UserDefaults.standard.set(period.rawValue, forKey: "period") } }

    /// Set after adding a site, so the Sites tab opens it.
    var openSite: UUID?
    /// Goes up each time a tab is tapped while it's already showing.
    var homeTaps: [String: Int] = [:]
    /// The row whose Delete button shows. One at a time.
    var swiped: UUID?

    private(set) var overview: Overview?
    private(set) var overviewError: String?
    private var overviewKey = ""

    /// Visitors in the last 5 minutes.
    private(set) var online: Int?
    /// The same for each site by itself.
    private(set) var presence: [UUID: Int] = [:]
    private(set) var terms: [MentionTerm] = []
    private(set) var termsLoaded = false
    private(set) var mentionDays: [MentionDay] = []
    private(set) var searching: Set<UUID> = []
    /// nil until the first answer.
    private(set) var insightDays: [SiteInsightDays]?
    private(set) var insights: [Insight] = []
    private(set) var seenInsights = Set(UserDefaults.standard.stringArray(forKey: "seenInsights") ?? [])

    private(set) var keywords: [Keyword] = []
    private(set) var alerts: [RankAlert] = []
    private(set) var rankingsLoaded = false
    private(set) var rankingsError: String?
    private(set) var checking: Set<UUID> = []
    /// How far "Check all" has come.
    private(set) var checkingAll: (done: Int, total: Int)?
    /// Whether the server checks every keyword once a day. nil until it's known.
    private(set) var autoCheck: Bool?
    private(set) var notifying = RankNotifier.isEnabled
    /// Set once the server says no Serper key has been added yet.
    private(set) var searchKeyMissing = false

    private let backend = Backend.shared

    init() {
        siteID = UserDefaults.standard.string(forKey: "site").flatMap(UUID.init)
        period = Period(rawValue: UserDefaults.standard.integer(forKey: "period")) ?? .month
        if let cached: [Site] = DiskCache.load("sites") {
            sites = cached
            phase = .ready
        }
        keywords = DiskCache.load("keywords") ?? []
    }

    var selectedSites: [Site] { siteID.flatMap { id in sites.first { $0.id == id } }.map { [$0] } ?? sites }
    /// Money is shown in the selected site's currency, or the most common one.
    var currency: String {
        let all = selectedSites.map(\.currency)
        return Dictionary(grouping: all) { $0 }.max { ($0.value.count, $1.key) < ($1.value.count, $0.key) }?.key ?? "USD"
    }

    static func text(_ error: Error) -> String {
        if let e = error as? URLError {
            return e.code == .notConnectedToInternet ? "You're offline" : "Couldn't reach Klout. Check your connection."
        }
        return (error as? BackendError)?.message ?? "Something went wrong. Try again."
    }

    private static func isCancelled(_ error: Error) -> Bool {
        error is CancellationError || (error as? URLError)?.code == .cancelled
    }

    // MARK: Sites

    func loadSites() async {
        #if DEBUG
        if Demo.on { (sites, phase) = (Demo.sites, .ready)
            if !sites.contains(where: { $0.id == siteID }) { siteID = nil }
            return }
        #endif
        do {
            sites = try await backend.sites()
            if let siteID, !sites.contains(where: { $0.id == siteID }) { self.siteID = nil }
            DiskCache.save(sites, for: "sites")
            // Without a website there can still be keywords to show.
            if sites.isEmpty, !rankingsLoaded { await loadRankings() }
            phase = .ready
        } catch {
            if Self.isCancelled(error) { return }
            if phase != .ready { phase = .failed(Self.text(error)) }
        }
    }

    func loadPresence() async {
        #if DEBUG
        if Demo.on { presence = Dictionary(uniqueKeysWithValues: Demo.sites.prefix(2).enumerated().map { ($1.id, $0 == 0 ? 12 : 1) }); return }
        #endif
        guard !sites.isEmpty else { return }
        // Not worth an error of its own. An old count would be wrong, so it goes.
        guard let now = try? await backend.presence(sites: sites) else {
            if !Task.isCancelled { presence = [:] }
            return
        }
        presence = Dictionary(uniqueKeysWithValues: now.map { ($0.siteId, $0.online) })
        for p in now {
            if let seen = p.lastEventAt, let i = sites.firstIndex(where: { $0.id == p.siteId }) { sites[i].lastEventAt = seen }
        }
    }

    func addSite(name: String, host: String, currency: String) async throws -> UUID {
        let id = try await backend.addSite(name: name, host: host, currency: currency)
        await loadSites()
        // Keywords tracked for this address before now belong to the site.
        await loadRankings()
        return id
    }

    func updateSite(_ id: UUID, name: String, host: String, currency: String) async throws {
        var hosts = sites.first { $0.id == id }?.allowedHosts ?? []
        if !hosts.contains(host) { hosts.append(host) }
        try await backend.update("klout_sites", id: id, ["name": name, "domain": host, "currency": currency, "allowed_hosts": hosts])
        await loadSites()
    }

    func deleteSite(_ id: UUID) async throws {
        try await backend.delete("klout_sites", id: id)
        overview = nil
        overviewKey = ""
        await loadSites()
        await loadRankings()
    }

    // MARK: Overview

    func loadOverview() async {
        #if DEBUG
        if Demo.on {
            (overview, mentionDays, terms, termsLoaded, online) = (Demo.overview(period, all: selectedSites.count > 1), Demo.days(period), [Demo.term], true, 12)
            setInsights(Demo.insightDays(selectedSites))
            return
        }
        #endif
        let scope = selectedSites
        guard !scope.isEmpty else { overview = nil; return }
        let key = "overview-\(siteID?.uuidString ?? "all")-\(period.rawValue)"
        if key != overviewKey {
            overviewKey = key
            overview = DiskCache.load(key)
            mentionDays = []
            online = nil
        }
        if insightScope != siteID { (insightScope, insightDays, insights) = (siteID, nil, []) }
        // Extras: the figures don't wait for them, or fail with them.
        async let extras: Void = loadMentions(key: key)
        do {
            let fresh = try await backend.overview(sites: scope, period: period, currency: currency)
            guard key == overviewKey else { return }
            overview = fresh
            overviewError = nil
            DiskCache.save(fresh, for: key)
        } catch {
            if key == overviewKey, !Self.isCancelled(error) { overviewError = Self.text(error) }
        }
        await extras
    }

    // MARK: Insights

    private var insightScope: UUID?

    private func setInsights(_ days: [SiteInsightDays]) {
        insightDays = days
        insights = Insights.find(days, today: Period.day(Date()))
    }

    func siteName(_ id: UUID) -> String { sites.first { $0.id == id }?.name ?? "" }

    func markSeen(_ insight: Insight) {
        guard seenInsights.insert(insight.id).inserted else { return }
        UserDefaults.standard.set(Array(seenInsights), forKey: "seenInsights")
    }

    func segments(of insight: Insight) async throws -> [InsightSegment] {
        #if DEBUG
        if Demo.on { return Demo.segments }
        #endif
        return try await backend.segments(of: insight)
    }

    private func loadMentions(key: String) async {
        let scope = selectedSites, period = period
        async let live = try? backend.live(sites: scope)
        async let days = try? backend.mentionDays(sites: scope, period: period)
        async let following = try? backend.mentionTerms()
        async let history = try? backend.insightDays(sites: scope)
        let (l, d, t, h) = await (live, days, following, history)
        guard key == overviewKey else { return }
        if let h { setInsights(h) }
        if let l { online = l.activeVisitors }
        if let d { mentionDays = d }
        if let t { terms = t; termsLoaded = true }
    }

    /// The page shown in the web view, over whichever screen asked for it.
    var page: OpenPage?
    /// Why a page couldn't be opened.
    var pageError: String?

    func open(path: String, site: UUID? = nil) async {
        let scope = selectedSites
        var id = site ?? (scope.count == 1 ? scope[0].id : nil)
        if id == nil {
            do { id = try await backend.pageSite(sites: scope, path: path) } catch { pageError = Self.text(error); return }
        }
        guard let url = PageLink.url(domain: scope.first { $0.id == id }?.domain, path: path) else {
            pageError = "Klout doesn't know this page's web address. Check the domain under Edit, on the site's page."
            return
        }
        page = OpenPage(url: url)
    }

    // MARK: Posts on X

    /// Phrases for the sites on screen.
    var visibleTerms: [MentionTerm] { terms.filter { t in selectedSites.contains { $0.id == t.siteId } } }

    func posts(day: String) async throws -> [Mention] {
        #if DEBUG
        if Demo.on { return mentionDays.first { $0.day == day }.map { Array(Demo.posts.prefix($0.count)) } ?? [] }
        #endif
        return try await backend.mentions(sites: selectedSites, day: day)
    }

    func loadTerms() async {
        #if DEBUG
        if Demo.on { return }
        #endif
        if let t = try? await backend.mentionTerms() { terms = t; termsLoaded = true }
    }

    func follow(_ term: String, site: UUID) async throws {
        let id = try await backend.addMentionTerm(site: site, term: term)
        await loadTerms()
        Task {
            searching.insert(id)
            // A failed search is saved on the phrase and shown there.
            try? await backend.findMentions(id)
            searching.remove(id)
            await loadMentions(key: overviewKey)
        }
    }

    func unfollow(_ id: UUID) async throws {
        try await backend.delete("klout_mention_terms", id: id)
        terms.removeAll { $0.id == id }
        await loadMentions(key: overviewKey)
    }

    // MARK: Rankings

    func loadRankings() async {
        #if DEBUG
        // Once, so that what was checked or deleted since stays that way.
        if Demo.on {
            if !rankingsLoaded { (keywords, alerts, rankingsLoaded) = (Demo.keywords, Demo.alerts, true) }
            return
        }
        #endif
        do {
            async let k = backend.keywords()
            async let a = backend.alerts()
            (keywords, alerts) = try await (k, a)
            rankingsLoaded = true
            rankingsError = nil
            DiskCache.save(keywords, for: "keywords")
            if let newest = alerts.first { RankNotifier.markSeen(newest.id) }
        } catch {
            if !Self.isCancelled(error) { rankingsError = Self.text(error) }
        }
    }

    /// Without a site, the address is only looked up in Google.
    func addKeyword(site: UUID?, keyword: String, domain: String, country: String, language: String, threshold: Int, boost: Bool) async throws {
        var home = site
        if home == nil { home = try await backend.trackDomain(domain) }
        guard let home else { return }
        let id = try await backend.addKeyword(site: home, keyword: keyword, domain: domain, country: country, language: language, threshold: threshold)
        var failure: Error?
        if boost { do { _ = try await backend.setBoost(id, on: true) } catch { failure = error } }
        await loadRankings()
        Task { await check(id) }
        // The keyword is saved either way; say why it is only checked daily.
        if let failure { rankingsError = "Added, but checked once a day. " + Self.text(failure) }
    }

    func setBoost(_ id: UUID, _ on: Bool) async throws {
        let until = try await backend.setBoost(id, on: on)
        if let i = keywords.firstIndex(where: { $0.id == id }) { keywords[i].boostUntil = until }
        DiskCache.save(keywords, for: "keywords")
    }

    func check(_ id: UUID) async {
        guard !checking.contains(id) else { return }
        if let error = await runCheck(id) { report(error) } else { await loadRankings() }
    }

    /// Everything that wasn't checked in the last few minutes, three at a time.
    func checkAll() async {
        guard checkingAll == nil else { return }
        let ids = Keyword.checkable(keywords).map(\.id).filter { !checking.contains($0) }
        guard !ids.isEmpty else { return }
        checkingAll = (0, ids.count)
        defer { checkingAll = nil }
        var waiting = ids[...], failure: Error?, stopped = false
        await withTaskGroup(of: Error?.self) { group in
            for _ in 0..<3 { if let id = waiting.popFirst() { group.addTask { await self.runCheck(id) } } }
            for await error in group {
                checkingAll?.done += 1
                if let error {
                    failure = failure ?? error
                    // Without a key or searches left, the rest would fail the same way.
                    if let e = error as? BackendError, e.isSearchLimit || e.isMissingSearchKey { (failure, stopped) = (e, true) }
                } else { await loadRankings() }
                if !stopped, let id = waiting.popFirst() { group.addTask { await self.runCheck(id) } }
            }
        }
        if let failure { report(failure) }
    }

    private func runCheck(_ id: UUID) async -> Error? {
        checking.insert(id)
        defer { checking.remove(id) }
        #if DEBUG
        if Demo.on {
            try? await Task.sleep(for: .milliseconds(400))
            if let i = keywords.firstIndex(where: { $0.id == id }) { keywords[i].lastCheckedAt = Date() }
            return nil
        }
        #endif
        do {
            try await backend.checkRank(id)
            searchKeyMissing = false
            return nil
        } catch { return error }
    }

    private func report(_ error: Error) {
        if let e = error as? BackendError, e.isMissingSearchKey { searchKeyMissing = true }
        else if !Self.isCancelled(error) { rankingsError = Self.text(error) }
    }

    // MARK: Automatic checks

    func loadCheckSettings() async {
        notifying = await RankNotifier.isActive()
        #if DEBUG
        if Demo.on { autoCheck = autoCheck ?? true; return }
        #endif
        if let on = try? await backend.autoCheck() { autoCheck = on }
    }

    func setAutoCheck(_ on: Bool) async throws {
        let before = autoCheck
        autoCheck = on
        #if DEBUG
        if Demo.on { return }
        #endif
        do { try await backend.setAutoCheck(on) } catch { autoCheck = before; throw error }
    }

    /// Returns false when iOS has notifications blocked.
    func setNotifying(_ on: Bool) async -> Bool {
        if on { notifying = await RankNotifier.enable(); return notifying }
        RankNotifier.disable()
        notifying = false
        return true
    }

    func setThreshold(_ id: UUID, _ value: Int) async throws {
        try await backend.update("klout_keywords", id: id, ["alert_threshold": value])
        if let i = keywords.firstIndex(where: { $0.id == id }) { keywords[i].alertThreshold = value }
    }

    func deleteKeyword(_ id: UUID) async throws {
        #if DEBUG
        if Demo.on { return keywords.removeAll { $0.id == id } }
        #endif
        try await backend.delete("klout_keywords", id: id)
        keywords.removeAll { $0.id == id }
        DiskCache.save(keywords, for: "keywords")
        await loadRankings()
    }
}
