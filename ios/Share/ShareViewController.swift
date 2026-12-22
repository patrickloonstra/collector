import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Delen > Collector. Neemt beelden en links aan, laat je een notitie toevoegen en zet alles in de inbox-map.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let model = ShareModel(context: extensionContext)
        let host = UIHostingController(rootView: ShareView(model: model))
        addChild(host)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(host.view)
        host.didMove(toParent: self)
        model.load()
    }
}

@MainActor
final class ShareModel: ObservableObject {
    enum Thing { case image(Data, String), link(URL, String?) }

    @Published var things: [Thing] = []
    @Published var previews: [UIImage] = []
    @Published var loading = true
    @Published var note = ""
    @Published var done: String?
    let context: NSExtensionContext?

    init(context: NSExtensionContext?) { self.context = context }

    var summary: String {
        let imgs = things.filter { if case .image = $0 { return true }; return false }.count
        let links = things.count - imgs
        if things.isEmpty { return loading ? "Even kijken wat je deelt…" : "Collector kan hier niets mee. Deel een beeld of een link." }
        var parts: [String] = []
        if imgs > 0 { parts.append(imgs == 1 ? "1 beeld" : "\(imgs) beelden") }
        if links > 0 { parts.append(links == 1 ? "1 link" : "\(links) links") }
        return parts.joined(separator: " en ")
    }
    var linkTitle: String? {
        for t in things { if case .link(let u, let title) = t { return title?.isEmpty == false ? title : u.host } }
        return nil
    }

    func load() {
        let items = (context?.inputItems as? [NSExtensionItem]) ?? []
        let title = items.first?.attributedContentText?.string ?? items.first?.attributedTitle?.string
        let providers = items.flatMap { $0.attachments ?? [] }
        Task {
            for p in providers {
                if let thing = await Self.read(p, title: title) {
                    things.append(thing)
                    if case .image(let data, _) = thing, previews.count < 4, let img = UIImage(data: data) { previews.append(img) }
                }
            }
            // dezelfde link komt soms als adres én als tekst
            var seen = Set<String>()
            things = things.filter { t in
                guard case .link(let u, _) = t else { return true }
                return seen.insert(u.absoluteString).inserted
            }
            loading = false
        }
    }

    func save() {
        let note = self.note.trimmingCharacters(in: .whitespacesAndNewlines)
        var inFolder = true
        for t in things {
            switch t {
            case .image(let data, let name): inFolder = Inbox.save(Inbox.image(data, name: name, note: note, source: nil)) && inFolder
            case .link(let url, let title): inFolder = Inbox.save(Inbox.link(url, title: title, note: note)) && inFolder
            }
        }
        done = Inbox.folderName == nil
            ? "Bewaard op je iPhone. Open Collector en kies een map, dan gaat het daarheen."
            : inFolder ? "In je inbox. Collector op je Mac haalt het op." : "Bewaard op je iPhone. Het gaat naar je map zodra die bereikbaar is."
        DispatchQueue.main.asyncAfter(deadline: .now() + (inFolder ? 0.9 : 2.2)) { [context] in context?.completeRequest(returningItems: nil) }
    }

    func cancel() { context?.cancelRequest(withError: NSError(domain: "Collector", code: 0)) }

    // MARK: lezen wat er gedeeld wordt

    private static func read(_ p: NSItemProvider, title: String?) async -> Thing? {
        if p.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
            let type = p.registeredTypeIdentifiers.compactMap(UTType.init).first { $0.conforms(to: .image) } ?? .image
            guard let data = await loadData(p, type) else { return nil }
            return image(data, type: type, suggested: p.suggestedName)
        }
        if p.hasItemConformingToTypeIdentifier(UTType.url.identifier), let url = await loadURL(p) {
            if url.isFileURL {
                guard let data = try? Data(contentsOf: url), let type = UTType(filenameExtension: url.pathExtension), type.conforms(to: .image) else { return nil }
                return image(data, type: type, suggested: url.deletingPathExtension().lastPathComponent)
            }
            if url.scheme == "http" || url.scheme == "https" { return .link(url, title) }
            return nil
        }
        if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier), let text = await loadText(p), let url = firstURL(in: text) {
            return .link(url, title)
        }
        return nil
    }

    /// JPG, PNG, GIF en WebP blijven zoals ze zijn; de rest (HEIC van de camera) wordt JPG, want dat leest Collector op de Mac overal.
    private static func image(_ data: Data, type: UTType, suggested: String?) -> Thing? {
        let base = (suggested?.isEmpty == false ? suggested! : "iPhone " + Inbox.stamp()).replacingOccurrences(of: "/", with: "-")
        for (t, ext) in [(UTType.jpeg, "jpg"), (UTType.png, "png"), (UTType.gif, "gif"), (UTType.webP, "webp")] where type.conforms(to: t) {
            return .image(data, base + "." + ext)
        }
        guard let img = UIImage(data: data), let jpg = img.jpegData(compressionQuality: 0.9) else { return nil }
        return .image(jpg, base + ".jpg")
    }

    private static func loadData(_ p: NSItemProvider, _ type: UTType) async -> Data? {
        await withCheckedContinuation { c in
            p.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, _ in c.resume(returning: data) }
        }
    }
    private static func loadURL(_ p: NSItemProvider) async -> URL? {
        await withCheckedContinuation { c in
            _ = p.loadObject(ofClass: URL.self) { url, _ in c.resume(returning: url) }
        }
    }
    private static func loadText(_ p: NSItemProvider) async -> String? {
        await withCheckedContinuation { c in
            _ = p.loadObject(ofClass: String.self) { s, _ in c.resume(returning: s) }
        }
    }
    private static func firstURL(in text: String) -> URL? {
        let d = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        let m = d?.firstMatch(in: text, range: NSRange(text.startIndex..., in: text))
        guard let u = m?.url, u.scheme == "http" || u.scheme == "https" else { return nil }
        return u
    }
}

struct ShareView: View {
    @ObservedObject var model: ShareModel
    private let ink = Color(red: 6 / 255, green: 43 / 255, blue: 30 / 255)
    private let cream = Color(red: 250 / 255, green: 243 / 255, blue: 234 / 255)

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Button("Annuleer") { model.cancel() }.font(.funnel(17)).foregroundStyle(ink)
                Spacer()
                Text("Collector").font(.funnel(17, .semibold)).foregroundStyle(ink)
                Spacer()
                Button("Bewaar") { model.save() }.font(.funnel(17, .semibold)).foregroundStyle(ink)
                    .disabled(model.things.isEmpty || model.done != nil)
            }
            if let done = model.done {
                Spacer()
                Text(done).font(.funnel(22)).foregroundStyle(ink).frame(maxWidth: .infinity, alignment: .center).multilineTextAlignment(.center)
                Spacer()
            } else {
                if !model.previews.isEmpty {
                    HStack(spacing: 8) {
                        ForEach(model.previews.indices, id: \.self) { i in
                            Image(uiImage: model.previews[i]).resizable().scaledToFill()
                                .frame(width: 72, height: 72).clipped().clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                    }
                }
                Text(model.summary).font(.funnel(22)).foregroundStyle(ink)
                if let t = model.linkTitle { Text(t).font(.funnel(16)).foregroundStyle(ink.opacity(0.7)).lineLimit(2) }
                TextField("Notitie (mag leeg)", text: $model.note, axis: .vertical)
                    .font(.funnel(17)).lineLimit(1...4)
                    .padding(12).background(RoundedRectangle(cornerRadius: 10).stroke(ink.opacity(0.25)))
                if Inbox.folderName == nil {
                    Text("Je hebt nog geen map gekozen. Het blijft op je iPhone tot je in Collector een map kiest.")
                        .font(.funnel(15)).foregroundStyle(ink.opacity(0.7))
                }
                Spacer()
            }
        }
        .padding(20)
        .background(cream.ignoresSafeArea())
    }
}
