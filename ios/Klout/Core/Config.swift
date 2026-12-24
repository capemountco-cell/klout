import Foundation

/// Klout's database lives in the fillsign Supabase project, in klout_* tables.
/// The publishable key is public by design; row-level security protects data.
enum Config {
    static let supabaseURL = "https://qxicmbqqyedtggaowvrr.supabase.co"
    static let publishableKey = "sb_publishable_2DraoIRP7pOVEWa6syJeFQ_iA6qyw5M"
    static let collectorURL = supabaseURL + "/functions/v1/klout-collect"
    static let rankTask = "site.klout.app.ranks"
    static let rankDepth = 100
}
