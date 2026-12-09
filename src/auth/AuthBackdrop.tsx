import mainBuilding from "../assets/qcu-main-building.jpg";

// A still local campus photograph keeps the login scene readable and removes
// the need for a pause control. The gradient remains if the photo fails to load.
export function AuthBackdrop() {
  return (
    <div className="auth-backdrop" aria-hidden="true">
      <img src={mainBuilding} alt="" className="auth-campus-photo" decoding="async" />
      <div className="auth-gradient" />
    </div>
  );
}
