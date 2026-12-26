import UserNotifications
import XCTest
@testable import Thingtime

final class NotificationBannerActionTests: XCTestCase {
    private let push: [AnyHashable: Any] = [
        "notificationId": "lopu-reminder-1",
        "url": "/lopu/recordings",
        "dontShowAgainUrl": "/notifications?dontShowAgain=lopu-reminder-1"
    ]

    func testATapOpensTheNotificationAndTheActionOpensItsOwnPage() {
        XCTAssertEqual(ThingtimeNativeNotifications.path(for: push, action: UNNotificationDefaultActionIdentifier), "/lopu/recordings")
        XCTAssertEqual(
            ThingtimeNativeNotifications.path(for: push, action: ThingtimeNativeNotifications.dontShowAgainAction),
            "/notifications?dontShowAgain=lopu-reminder-1"
        )
    }

    func testAnOlderPushWithoutTheLinkOpensNothingForTheAction() {
        // Never the notification's own page: the press asked to turn it off, not to open it.
        XCTAssertNil(ThingtimeNativeNotifications.path(for: ["url": "/post/1"], action: ThingtimeNativeNotifications.dontShowAgainAction))
    }

    @MainActor
    func testTheAppRegistersTheActionWithTheSystem() async {
        ThingtimeNativeNotifications.registerNotificationCategories()
        let categories = await UNUserNotificationCenter.current().notificationCategories()
        let category = categories.first { $0.identifier == ThingtimeNativeNotifications.notificationCategory }
        XCTAssertEqual(category?.actions.map(\.identifier), [ThingtimeNativeNotifications.dontShowAgainAction])
        XCTAssertEqual(category?.actions.first?.title, "Don't show again")
        // It opens the app, where the page asks; it never turns anything off by itself.
        XCTAssertEqual(category?.actions.first?.options, [.foreground])
    }

    func testTheCategoryMatchesTheServerPayload() {
        // remix/app/api/utils/notifications/apns.ts APNS_NOTIFICATION_CATEGORY
        XCTAssertEqual(ThingtimeNativeNotifications.notificationCategory, "thingtime.notification")
    }
}
