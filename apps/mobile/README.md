# VIMS Events — Flutter Mobile App (`apps/mobile`) + Rust Backend (`apps/api-rust`)

## Run Rust Backend (`apps/api-rust`)
```powershell
cd apps/api-rust
cargo run
# Runs on http://127.0.0.1:4001/api/v1 (connects to PostgreSQL event_vims_se)
```

## Run Flutter Mobile App (`apps/mobile`)
```powershell
cd apps/mobile
flutter pub get
flutter run
```
Set your **Rust Backend API URL** inside the app's **Settings** tab.
