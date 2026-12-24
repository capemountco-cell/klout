import Foundation
import Observation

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

    private(set) var overview: Overview?
    private(set) var overviewError: String?
    private var overviewKey = ""

    private(set) var keywords: [Keyword] = []
    private(set) var alerts: [RankAlert] = []
    private(set) var rankingsLoaded = false
    private(set) var rankingsError: String?
    private(set) var checking: Set<UUID> = []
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
    var scopeTitle: String { selectedSites.count == 1 ? selectedSites[0].name : "All sites" }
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
        do {
            sites = try await backend.sites()
            if let siteID, !sites.contains(where: { $0.id == siteID }) { self.siteID = nil }
            DiskCache.save(sites, for: "sites")
            phase = .ready
        } catch {
            if Self.isCancelled(error) { return }
            if phase != .ready { phase = .failed(Self.text(error)) }
        }
    }

    func addSite(name: String, host: String, currency: String) async throws -> UUID {
        let id = try await backend.addSite(name: name, host: host, currency: currency)
        await loadSites()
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
        let scope = selectedSites
        guard !scope.isEmpty else { overview = nil; return }
        let key = "overview-\(siteID?.uuidString ?? "all")-\(period.rawValue)"
        if key != overviewKey {
            overviewKey = key
            overview = DiskCache.load(key)
        }
        do {
            let fresh = try await backend.overview(sites: scope, period: period, currency: currency)
            guard key == overviewKey else { return }
            overview = fresh
            overviewError = nil
            DiskCache.save(fresh, for: key)
        } catch {
            if key == overviewKey, !Self.isCancelled(error) { overviewError = Self.text(error) }
        }
    }

    // MARK: Rankings

    func loadRankings() async {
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

    func addKeyword(site: UUID, keyword: String, domain: String, country: String, language: String, threshold: Int, boost: Bool) async throws {
        let id = try await backend.addKeyword(site: site, keyword: keyword, domain: domain, country: country, language: language, threshold: threshold)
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
        guard checking.insert(id).inserted else { return }
        defer { checking.remove(id) }
        do {
            try await backend.checkRank(id)
            searchKeyMissing = false
        } catch let e as BackendError where e.isMissingSearchKey {
            searchKeyMissing = true
            return
        } catch {
            if !Self.isCancelled(error) { rankingsError = Self.text(error) }
            return
        }
        await loadRankings()
    }

    func setThreshold(_ id: UUID, _ value: Int) async throws {
        try await backend.update("klout_keywords", id: id, ["alert_threshold": value])
        if let i = keywords.firstIndex(where: { $0.id == id }) { keywords[i].alertThreshold = value }
    }

    func deleteKeyword(_ id: UUID) async throws {
        try await backend.delete("klout_keywords", id: id)
        keywords.removeAll { $0.id == id }
        DiskCache.save(keywords, for: "keywords")
        await loadRankings()
    }
}
