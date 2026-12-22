import SwiftUI
import UniformTypeIdentifiers

@main
struct CollectorApp: App {
    var body: some Scene {
        WindowGroup { HomeView() }
    }
}

/// Het enige scherm: welke map je inbox is, en wat er nog op de iPhone wacht.
/// Verzamelen zelf gebeurt via het deelmenu (Delen > Collector).
struct HomeView: View {
    @Environment(\.scenePhase) private var phase
    @State private var folder = Inbox.folderName
    @State private var waiting = Inbox.waiting
    @State private var picking = false
    @State private var problem: String?

    private let ink = Color(red: 6 / 255, green: 43 / 255, blue: 30 / 255)
    private let cream = Color(red: 250 / 255, green: 243 / 255, blue: 234 / 255)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Image("Logo").resizable().scaledToFit().frame(width: 44, height: 44).padding(.top, 28)
                Text("Collector").font(.funnel(40)).foregroundStyle(ink)

                if let folder {
                    Text("Wat je deelt naar Collector komt in de map \(folder). Collector op je Mac haalt het daar weg en zet het in je bibliotheek.")
                        .font(.funnel(18)).foregroundStyle(ink)
                    Text("Deel een foto, beeld of link en kies Collector in het deelmenu. Staat Collector er niet bij, kies dan Meer en zet hem aan.")
                        .font(.funnel(16)).foregroundStyle(ink.opacity(0.7))
                    if waiting > 0 {
                        Text(waiting == 1 ? "Er wacht nog 1 item op je iPhone, omdat de map niet bereikbaar was." : "Er wachten nog \(waiting) items op je iPhone, omdat de map niet bereikbaar was.")
                            .font(.funnel(16)).foregroundStyle(ink)
                        button("Nu naar de map sturen") { send() }
                    }
                    button("Andere map kiezen", secondary: true) { picking = true }
                } else {
                    Text("Kies eerst een map. Daar zet Collector wat je deelt, en daar haalt Collector op je Mac het weer op.")
                        .font(.funnel(18)).foregroundStyle(ink)
                    Text("Kies bijvoorbeeld een map in iCloud Drive. Op je Mac kies je dezelfde map in Instellingen > Inbox van je iPhone. Je bepaalt zelf waar je beelden staan; er gaat niets via een server van ons.")
                        .font(.funnel(16)).foregroundStyle(ink.opacity(0.7))
                    button("Kies een map") { picking = true }
                }
                if let problem { Text(problem).font(.funnel(15)).foregroundStyle(.red) }
            }
            .padding(.horizontal, 24)
            .frame(maxWidth: 560, alignment: .leading)
        }
        .background(cream.ignoresSafeArea())
        .fileImporter(isPresented: $picking, allowedContentTypes: [.folder]) { result in
            switch result {
            case .success(let url):
                do { try Inbox.setFolder(url); folder = Inbox.folderName; problem = nil; send() }
                catch { problem = "Deze map kan Collector niet gebruiken. Kies een andere." }
            case .failure: break
            }
        }
        .onChange(of: phase) { p in if p == .active { send() } }
        .onAppear { send() }
    }

    private func send() {
        waiting = Inbox.flush()
        waiting = Inbox.waiting
    }

    private func button(_ title: String, secondary: Bool = false, run: @escaping () -> Void) -> some View {
        Button(action: run) {
            Text(title).font(.funnel(17, .medium))
                .padding(.horizontal, 22).padding(.vertical, 13)
                .foregroundStyle(secondary ? ink : cream)
                .background(Capsule().fill(secondary ? Color.clear : ink))
                .overlay(Capsule().stroke(ink, lineWidth: secondary ? 1 : 0))
        }
    }
}
