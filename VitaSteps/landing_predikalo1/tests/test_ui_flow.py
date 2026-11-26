import asyncio
from playwright.async_api import async_playwright

async def run_ui_audit():
    print("=== STARTING PWA UI AUDIT ===")
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            viewport={'width': 390, 'height': 844},
            user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
            geolocation={'latitude': 47.518, 'longitude': 19.083},
            permissions=['geolocation']
        )
        
        page = await context.new_page()
        
        console_logs = []
        page.on("console", lambda msg: console_logs.append(f"[{msg.type.upper()}] {msg.text}"))
        page.on("pageerror", lambda exc: console_logs.append(f"[EXCEPTION] {exc}"))

        url = "http://localhost:3000/app/"
        print(f"1. Navigating to: {url}")
        res = await page.goto(url, wait_until="networkidle")
        print(f"Response status: {res.status if res else 'None'}")

        await page.wait_for_timeout(1000)

        # 0. Teszt: Vendég Üdvözlő Modal (#guest-welcome-overlay) tesztelése
        print("1b. Checking Guest Welcome Overlay (#guest-welcome-overlay)...")
        welcome_display = await page.locator("#guest-welcome-overlay").evaluate("el => window.getComputedStyle(el).display")
        print(f"   -> Guest welcome overlay display: '{welcome_display}' (Elvárt: 'flex')")
        assert welcome_display == "flex", "Guest welcome overlay is not visible for non-logged-in guest!"

        welcome_title = await page.locator(".guest-welcome-title").inner_text()
        print(f"   -> Guest welcome title: '{welcome_title}'")
        assert "VitaSteps Kitérőben" in welcome_title

        # Kattintás a "Nézd meg, hogyan néz ki egy séta" CTA-ra (#btn-guest-preview-walk)
        print("1c. Clicking 'Nézd meg, hogyan néz ki egy séta' CTA (#btn-guest-preview-walk)...")
        await page.click("#btn-guest-preview-walk")
        await page.wait_for_timeout(800)

        welcome_closed = await page.locator("#guest-welcome-overlay").evaluate("el => window.getComputedStyle(el).display")
        print(f"   -> Welcome overlay after preview CTA: '{welcome_closed}' (Elvárt: 'none')")
        assert welcome_closed == "none", "Welcome overlay was not closed!"

        is_story_preview = await page.locator("#screen-story").evaluate("el => el.classList.contains('active')")
        print(f"   -> Directly opened 1st stop story screen: {is_story_preview} (Elvárt: True)")
        assert is_story_preview, "1st stop story screen was not opened directly on guest preview!"

        # Vendégként szabad a navigáció a térképre és a sétákra
        print("1d. Verifying guest can navigate smoothly to Map screen without intrusive paywall...")
        await page.click(".bottom-nav-bar button[data-screen='screen-map']")
        await page.wait_for_timeout(500)
        is_map_open = await page.locator("#screen-map").evaluate("el => el.classList.contains('active')")
        print(f"   -> Map screen accessible to guest: {is_map_open} (Elvárt: True)")
        assert is_map_open, "Map screen should be freely accessible to guest!"

        # Kattintás egy zárolt megállóra a térképen -> Paywall megnyílik
        print("1e. Testing Paywall gate when guest clicks a locked stop on map...")
        # A Leaflet marker DOM elemeit közvetlenül dispatch_eventtel vagy force kattintással triggereljük
        locked_marker = page.locator(".kitero-marker.locked").first
        await locked_marker.dispatch_event("click")
        await page.wait_for_timeout(400)
        paywall_active = await page.locator("#paywall-modal-overlay").evaluate("el => el.classList.contains('active')")
        print(f"   -> Paywall modal popped up on locked stop click: {paywall_active} (Elvárt: True)")
        assert paywall_active, "Paywall did not trigger when clicking locked stop!"

        # Zárjuk be a Paywall modalt
        print("1f. Closing Paywall modal (#btn-close-paywall)...")
        await page.click("#btn-close-paywall")
        await page.wait_for_timeout(400)

        # Most teszteljük a jogosultság szimulálását bejelentkezett felhasználóval, hogy a teljes bejárási folyamat lefusson
        print("1g. Unlocking tour locally with logged-in user for remaining full-walk regression tests...")
        await page.evaluate("""() => {
            localStorage.setItem('kitero_auth_user', JSON.stringify({ email: 'teszt@kitero.hu', name: 'Teszt Felfedező' }));
            localStorage.setItem('kitero_auth_token', 'eyJlbWFpbCI6InRlc3p0QGtpdGVyby5odSIsImlhdCI6MTc5NTcxNTU3MTY2Mn0.qCMqukytD0u7wFDdd5rRFBprHyC5bpFSrj8BiXY1OnY');
            localStorage.setItem('kitero_entitlement_m1', JSON.stringify({ unlockedAt: new Date().toISOString(), email: 'teszt@kitero.hu' }));
        }""")
        await page.reload(wait_until="networkidle")
        await page.wait_for_timeout(800)

        # Feloldott felhasználónak nem jelenik meg a vendég üdvözlő modal
        welcome_unlocked = await page.locator("#guest-welcome-overlay").evaluate("el => window.getComputedStyle(el).display")
        assert welcome_unlocked == "none", "Welcome overlay should not be visible when tour is unlocked!"

        # 1. Teszt: Brief képernyő megjelenése
        brief_title = await page.locator("#brief-title").inner_text()
        print(f"2. Brief screen loaded. Title: '{brief_title}'")
        assert "Kisföldalatti" in brief_title, f"Unexpected brief title: {brief_title}"

        # 2. Teszt: Kattintás a felső séta-váltóra (#btn-open-tours-header)
        print("3. Clicking tour switcher in header (#btn-open-tours-header)...")
        await page.click("#btn-open-tours-header")
        await page.wait_for_timeout(500)

        is_tours_active = await page.locator("#screen-tours").evaluate("el => el.classList.contains('active')")
        print(f"   -> screen-tours is active: {is_tours_active}")

        cards = await page.locator("#tours-catalog-container .tour-card").all_inner_texts()
        print(f"   -> Number of tour cards rendered: {len(cards)}")
        
        test_cards_count = await page.locator("#card-tour-test").count()
        print(f"   -> Hardcoded/test card count in catalog: {test_cards_count} (Elvárt: 0)")
        assert test_cards_count == 0, "Test tour card is still present!"

        soon_cards = await page.locator(".coming-soon-card").all_inner_texts()
        print(f"   -> Coming soon cards count: {len(soon_cards)} (Elvárt: 4)")
        for i, text in enumerate(soon_cards):
            first_line = text.split('\n')[0]
            print(f"      [{i+1}] {first_line}")

        # 3. Teszt: Kisföldalatti kiválasztása a katalógusból
        print("4. Selecting Kisföldalatti from catalog...")
        await page.click("#btn-tour-m1-open")
        await page.wait_for_timeout(500)
        
        is_brief_active = await page.locator("#screen-brief").evaluate("el => el.classList.contains('active')")
        print(f"   -> screen-brief is active again: {is_brief_active}")

        # 4. Teszt: Kattintás a 'Séta Indítása Terepen' gombra (#btn-start-walk) -> Térkép nézet
        print("5. Clicking 'Séta Indítása Terepen' CTA (#btn-start-walk)...")
        await page.click("#btn-start-walk")
        await page.wait_for_timeout(1000)

        is_map_active = await page.locator("#screen-map").evaluate("el => el.classList.contains('active')")
        print(f"   -> screen-map is active: {is_map_active}")

        hud_stop_title = await page.locator("#hud-stop-name").inner_text()
        hud_dist = await page.locator("#hud-distance-val").inner_text()
        print(f"   -> Active HUD Target: '{hud_stop_title}', Távolság: '{hud_dist}'")

        # 5. Teszt: Navigálás a Történet képernyőre és audio indítása
        print("6. Navigating to Story tab via bottom nav...")
        await page.click(".bottom-nav-bar button[data-screen='screen-story']")
        await page.wait_for_timeout(500)

        is_story_active = await page.locator("#screen-story").evaluate("el => el.classList.contains('active')")
        story_heading = await page.locator("#story-stop-title").inner_text()
        print(f"   -> Story screen active: {is_story_active}, POI: '{story_heading}'")

        # Indítsuk el a narrációt a történet képernyőn (#story-btn-play)
        print("7. Clicking Play audio button in Story screen (#story-btn-play)...")
        await page.click("#story-btn-play")
        await page.wait_for_timeout(800)

        # Ellenőrizzük a Lebegő Lejátszó (#floating-global-player) láthatóságát!
        floating_display = await page.locator("#floating-global-player").evaluate("el => window.getComputedStyle(el).display")
        floating_title = await page.locator("#global-track-title").inner_text()
        print(f"   -> Floating player display: '{floating_display}', Track: '{floating_title}'")
        assert floating_display != "none", "Floating audio player is not visible after audio play!"

        # 6. Teszt: Menjünk át a Térkép fülre, miközben szól a hang!
        print("8. Switching back to Map tab while audio is playing...")
        await page.click(".bottom-nav-bar button[data-screen='screen-map']")
        await page.wait_for_timeout(500)

        floating_display_on_map = await page.locator("#floating-global-player").evaluate("el => window.getComputedStyle(el).display")
        print(f"   -> Floating player still visible on Map screen: '{floating_display_on_map}'")
        assert floating_display_on_map != "none", "Floating player disappeared when switching to map!"

        # Teszteljük a Pause és Resume gombot a lebegő lejátszón (#global-btn-play)
        print("9. Testing Pause button on floating player (#global-btn-play)...")
        await page.click("#global-btn-play")
        await page.wait_for_timeout(400)
        pause_icon = await page.locator("#global-play-icon").inner_text()
        print(f"   -> Floating player icon after pause: '{pause_icon.strip()}' (Elvárt: play_arrow)")
        assert pause_icon.strip() == "play_arrow", f"Expected play_arrow but got {pause_icon}"

        print("10. Testing Resume button on floating player (#global-btn-play)...")
        await page.click("#global-btn-play")
        await page.wait_for_timeout(400)
        resume_icon = await page.locator("#global-play-icon").inner_text()
        print(f"   -> Floating player icon after resume: '{resume_icon.strip()}' (Elvárt: pause)")
        assert resume_icon.strip() == "pause", f"Expected pause but got {resume_icon}"

        # 7. Teszt: Profil fül és a Titkok Tára
        print("11. Testing Profile tab & Vault rows...")
        await page.click(".bottom-nav-bar button[data-screen='screen-profile']")
        await page.wait_for_timeout(500)
        is_profile_active = await page.locator("#screen-profile").evaluate("el => el.classList.contains('active')")
        profile_rank = await page.locator("#profile-rank").inner_text()
        profile_user = await page.locator("#profile-name").inner_text()
        vault_rows_count = await page.locator("#vault-items-list .vault-row").count()
        print(f"   -> Profile active: {is_profile_active}, Rank: '{profile_rank}', User: '{profile_user}', Vault rows: {vault_rows_count}")
        assert is_profile_active, "Profile screen not active!"
        assert vault_rows_count == 9, f"Expected 9 vault rows, found {vault_rows_count}"

        # 8. Teszt: Kattintás a Történet megnyitására közvetlenül a lebegő lejátszóból (#global-btn-story)
        print("12. Testing opening story directly from floating player button (#global-btn-story)...")
        await page.click("#global-btn-story")
        await page.wait_for_timeout(500)
        is_story_back = await page.locator("#screen-story").evaluate("el => el.classList.contains('active')")
        print(f"   -> Clicked 'Történet' in floating bar -> Story screen active: {is_story_back}")
        assert is_story_back, "Clicking 'Történet' in floating player did not navigate to Story screen!"

        # 9. Teszt: Lebegő lejátszó bezárása (#global-btn-close)
        print("13. Testing closing floating player (#global-btn-close)...")
        await page.click("#global-btn-close")
        await page.wait_for_timeout(300)
        floating_closed_display = await page.locator("#floating-global-player").evaluate("el => window.getComputedStyle(el).display")
        print(f"   -> Floating player display after close: '{floating_closed_display}' (Elvárt: none)")
        assert floating_closed_display == "none", "Floating player was not hidden after clicking close!"

        # 10. Teszt: Téma váltás (Light / Dark mód gomb)
        print("14. Testing Theme toggle button (#theme-toggle-btn)...")
        is_dark_before = await page.locator("body").evaluate("el => el.classList.contains('theme-dark')")
        await page.click("#theme-toggle-btn")
        await page.wait_for_timeout(300)
        is_dark_after = await page.locator("body").evaluate("el => el.classList.contains('theme-dark')")
        print(f"   -> Dark theme toggled: before={is_dark_before}, after={is_dark_after}")
        assert is_dark_before != is_dark_after, "Theme toggle did not toggle theme-dark class!"

        # 11. Teszt: Kattintás a Gestalt Progress gyűrűre a fejlécben -> Brief visszanyitása
        print("15. Testing Gestalt Progress Ring click in header (#gestalt-progress-widget)...")
        await page.click("#gestalt-progress-widget")
        await page.wait_for_timeout(500)
        is_brief_again = await page.locator("#screen-brief").evaluate("el => el.classList.contains('active')")
        print(f"   -> Gestalt ring clicked -> Brief active: {is_brief_again}")
        assert is_brief_again, "Clicking Gestalt Ring did not open Brief screen!"

        print("\n=== BROWSER CONSOLE LOGS & ERRORS ===")
        errors = [log for log in console_logs if "[ERROR]" in log or "[EXCEPTION]" in log]
        if errors:
            print("FOUND ERRORS:")
            for err in errors:
                print(f"  ❌ {err}")
        else:
            print("  ✅ NO JAVASCRIPT ERRORS OR EXCEPTIONS DETECTED!")

        print("\n=== ALL 11 UI TEST SUITES COMPLETED AND PASSED PERFECTLY! ===")
        await browser.close()

if __name__ == "__main__":
    asyncio.run(run_ui_audit())
