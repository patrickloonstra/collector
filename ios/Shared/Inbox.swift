import Foundation
import SwiftUI
import UniformTypeIdentifiers

/// De inbox: een map die de gebruiker zelf kiest (iCloud Drive, Dropbox, een NAS, ...).
/// De iPhone zet er beelden en links in; Collector op de Mac haalt ze eruit.
/// Er gaat niets via een server van ons.
///
/// Vorm (dezelfde als `server/inbox.js` op de Mac):
///   beeld.jpg                    een beeld
///   beeld.jpg.collector.json     optioneel ernaast: { "title", "note", "source" }
///   Link <tijd>.collector.json   een link: { "url", "title", "note" }
enum Inbox {
    static let group = "group.nl.patrickloonstra.collector"
    private static let bookmarkKey = "inboxBookmark"
    private static let nameKey = "inboxName"

    static var defaults: UserDefaults { UserDefaults(suiteName: group) ?? .standard }

    /// Op de iPhone zelf: hier wacht wat nog niet in de map kon (map even onbereikbaar, of nog geen map gekozen).
    static var queue: URL {
        let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) ?? FileManager.default.temporaryDirectory
        let q = base.appendingPathComponent("Wachtrij", isDirectory: true)
        try? FileManager.default.createDirectory(at: q, withIntermediateDirectories: true)
        return q
    }

    // MARK: de gekozen map

    static var folderName: String? { defaults.string(forKey: nameKey) }

    static func setFolder(_ url: URL) throws {
        let ok = url.startAccessingSecurityScopedResource()
        defer { if ok { url.stopAccessingSecurityScopedResource() } }
        let data = try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
        defaults.set(data, forKey: bookmarkKey)
        defaults.set(url.lastPathComponent, forKey: nameKey)
    }

    static func clearFolder() {
        defaults.removeObject(forKey: bookmarkKey)
        defaults.removeObject(forKey: nameKey)
    }

    static func folder() -> URL? {
        guard let data = defaults.data(forKey: bookmarkKey) else { return nil }
        var stale = false
        guard let url = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        if stale {
            let ok = url.startAccessingSecurityScopedResource()
            if let fresh = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) { defaults.set(fresh, forKey: bookmarkKey) }
            if ok { url.stopAccessingSecurityScopedResource() }
        }
        return url
    }

    // MARK: bewaren

    struct Piece {
        var data: Data
        var name: String
    }

    /// Bewaart een beeld (met eventueel een briefje) of een link. Lukt de map niet, dan in de wachtrij.
    /// Geeft `true` als het in de map staat, `false` als het op de iPhone wacht.
    @discardableResult
    static func save(_ pieces: [Piece]) -> Bool {
        if let dir = folder(), write(pieces, in: dir, scoped: true) { return true }
        _ = write(pieces, in: queue, scoped: false)
        return false
    }

    static func image(_ data: Data, name: String, note: String?, source: String?) -> [Piece] {
        var meta: [String: String] = [:]
        if let note, !note.isEmpty { meta["note"] = note }
        if let source, !source.isEmpty { meta["source"] = source }
        var out: [Piece] = []
        // het briefje eerst: de Mac wacht met een briefje tot het beeld er ook is
        if !meta.isEmpty, let json = try? JSONSerialization.data(withJSONObject: meta) { out.append(Piece(data: json, name: name + ".collector.json")) }
        out.append(Piece(data: data, name: name))
        return out
    }

    static func link(_ url: URL, title: String?, note: String?) -> [Piece] {
        var meta: [String: String] = ["url": url.absoluteString]
        if let title, !title.isEmpty { meta["title"] = title }
        if let note, !note.isEmpty { meta["note"] = note }
        let json = (try? JSONSerialization.data(withJSONObject: meta)) ?? Data()
        return [Piece(data: json, name: "Link " + stamp() + ".collector.json")]
    }

    /// Zet wat in de wachtrij staat alsnog in de map. Geeft het aantal dat nog wacht.
    @discardableResult
    static func flush() -> Int {
        let fm = FileManager.default
        let files = ((try? fm.contentsOfDirectory(at: queue, includingPropertiesForKeys: nil)) ?? [])
            .filter { !$0.lastPathComponent.hasPrefix(".") }
            .sorted { a, b in
                // briefjes eerst, zodat het beeld nooit zonder zijn briefje aankomt
                let sa = a.lastPathComponent.hasSuffix(".collector.json"), sb = b.lastPathComponent.hasSuffix(".collector.json")
                return sa != sb ? sa : a.lastPathComponent < b.lastPathComponent
            }
        guard !files.isEmpty, let dir = folder() else { return files.count }
        var left = 0
        for f in files {
            guard let data = try? Data(contentsOf: f) else { left += 1; continue }
            if write([Piece(data: data, name: f.lastPathComponent)], in: dir, scoped: true) { try? fm.removeItem(at: f) } else { left += 1 }
        }
        return left
    }

    static var waiting: Int {
        ((try? FileManager.default.contentsOfDirectory(atPath: queue.path)) ?? [])
            .filter { !$0.hasPrefix(".") && !$0.hasSuffix(".collector.json") || $0.hasPrefix("Link ") }.count
    }

    // MARK: intern

    private static func write(_ pieces: [Piece], in dir: URL, scoped: Bool) -> Bool {
        let ok = scoped ? dir.startAccessingSecurityScopedResource() : false
        defer { if ok { dir.stopAccessingSecurityScopedResource() } }
        // een beeld en zijn briefje houden dezelfde naam
        var rename: [String: String] = [:]
        for p in pieces where !p.name.hasSuffix(".collector.json") || p.name.hasPrefix("Link ") {
            rename[p.name] = freeName(p.name, in: dir)
        }
        for p in pieces {
            var name = rename[p.name] ?? p.name
            if p.name.hasSuffix(".collector.json"), !p.name.hasPrefix("Link ") {
                let base = String(p.name.dropLast(".collector.json".count))
                name = (rename[base] ?? base) + ".collector.json"
            }
            var err: NSError?
            var done = false
            NSFileCoordinator().coordinate(writingItemAt: dir.appendingPathComponent(name), options: [], error: &err) { target in
                done = (try? p.data.write(to: target, options: .withoutOverwriting)) != nil
            }
            if !done || err != nil { return false }
        }
        return true
    }

    private static func freeName(_ wanted: String, in dir: URL) -> String {
        let fm = FileManager.default
        let ext = (wanted as NSString).pathExtension, stem = (wanted as NSString).deletingPathExtension
        for i in 0..<10000 {
            let name = i == 0 ? wanted : "\(stem) \(i + 1)" + (ext.isEmpty ? "" : ".\(ext)")
            if !fm.fileExists(atPath: dir.appendingPathComponent(name).path) { return name }
        }
        return stamp() + "-" + wanted
    }

    static func stamp() -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd HH.mm.ss"
        return f.string(from: Date())
    }
}

/// Eén letter voor alles, net als op de Mac.
extension Font {
    static func funnel(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .custom("Funnel Display", size: size).weight(weight)
    }
}
