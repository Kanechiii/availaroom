import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useAuth } from "./auth/AuthProvider";
import { AccountSecurity } from "./auth/AccountSecurity";
import { cleanDisplayName } from "./auth/displayName";

export type AccountProfile = {
  name: string;
  subtitle: string;
  email: string;
  photo: string | null;
  clock24: boolean;
};

type Props = {
  panel: "edit" | "settings";
  profile: AccountProfile;
  initials: string;
  dark: boolean;
  toggleTheme: () => void;
  save: (changes: Partial<Pick<AccountProfile, "name" | "photo" | "clock24">>) => boolean;
  close: () => void;
};

function Modal({ title, close, children, secondary = false }: {
  title: string; close: () => void; children: ReactNode; secondary?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const dismiss = () => {
    ref.current?.close();
    close();
  };
  return <dialog ref={ref} className="booking-modal profile-modal accessible-profile-dialog"
    aria-label={title} onCancel={event => {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }} onClick={event => {
      if (event.target !== event.currentTarget) return;
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
      const { clientX: x, clientY: y } = event;
      if (x < left || x > right || y < top || y > bottom) dismiss();
    }}>
    {!secondary && <button type="button" className="modal-close" onClick={dismiss} aria-label="Close">
      <Icon name="close" />
    </button>}
    <h2>{title}</h2>
    {children}
  </dialog>;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const center = { x: .5, y: .5 };

function CropPhoto({ file, cancel, apply }: {
  file: File; cancel: () => void; apply: (photo: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState(center);
  const drag = useRef<{ left: number; top: number; x: number; y: number } | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImage(img);
    img.onerror = () => setError(true);
    img.src = url;
    return () => {
      img.onload = img.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const size = image ? Math.min(image.naturalWidth, image.naturalHeight) / zoom : 0;
  const dx = image ? image.naturalWidth - size : 0;
  const dy = image ? image.naturalHeight - size : 0;
  useEffect(() => {
    if (!image) return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) { setError(true); return; }
    ctx.clearRect(0, 0, 384, 384);
    ctx.drawImage(image, position.x * dx, position.y * dy, size, size, 0, 0, 384, 384);
  }, [image, position, size, dx, dy]);

  return <Modal title="Crop photo" close={cancel} secondary>
    {error ? <p role="alert">This image could not be opened. Choose another photo.</p> :
      <div className="avatar-crop">
        <canvas ref={canvas} width={384} height={384} tabIndex={0} aria-label="Photo preview. Drag or use arrow keys to reposition."
          onPointerDown={e => {
            if (e.button !== 0 || !e.isPrimary) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { left: e.clientX, top: e.clientY, ...position };
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onPointerMove={e => {
            const start = drag.current;
            if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const scale = size / e.currentTarget.clientWidth;
            setPosition({
              x: dx ? clamp(start.x - (e.clientX - start.left) * scale / dx) : .5,
              y: dy ? clamp(start.y - (e.clientY - start.top) * scale / dy) : .5,
            });
          }}
          onKeyDown={e => {
            if (!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.key)) return;
            e.preventDefault();
            const x = Number(e.key === "ArrowLeft") - Number(e.key === "ArrowRight");
            const y = Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");
            setPosition({ x: dx ? clamp(position.x + x * .05) : .5, y: dy ? clamp(position.y + y * .05) : .5 });
          }} />
        <p>Drag or use arrow keys to reposition.</p>
        <label>Zoom <output>{Math.round(zoom * 100)}%</output>
          <input type="range" min="1" max="4" step=".05" value={zoom} aria-label="Zoom"
            onChange={event => setZoom(Number(event.target.value))} />
        </label>
      </div>}
    <div className="account-buttons">
      <button className="btn btn-ghost" type="button" onClick={cancel}>Cancel</button>
      {!error && <button className="btn btn-primary" type="button" disabled={!image}
        onClick={() => apply(canvas.current!.toDataURL("image/webp", .9))}>Use photo</button>}
    </div>
  </Modal>;
}

export function AccountDialog({ panel, profile, initials, dark, toggleTheme, save, close }: Props) {
  const auth = useAuth();
  const [original] = useState(profile);
  const [name, setName] = useState(profile.name);
  const [photo, setPhoto] = useState(profile.photo);
  const [file, setFile] = useState<File>();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const cleaned = cleanDisplayName(name);
  const nameChanged = cleaned !== original.name;
  const photoChanged = photo !== original.photo;
  const changed = nameChanged || photoChanged;
  const storageError = "Could not save on this device. Check your browser storage and try again.";
  const editor = <form className="account-editor" onSubmit={e => {
    e.preventDefault();
    if (!cleaned) { setError("Enter a username without an email address."); return; }
    if (changed) setConfirm(true);
  }}>
    <div className="profile-photo-editor">
      <span className="profile-avatar xl">
        {photo ? <img draggable={false} src={photo} alt="Profile preview" /> : initials}
      </span>
      <div className="profile-photo-controls">
        <label className="btn btn-soft profile-upload-btn">
          <Icon name="plus" size={15} /> {photo ? "Change photo" : "Add photo"}
          <input className="profile-photo-input" type="file" accept="image/png,image/jpeg,image/webp"
            onChange={e => {
              const selected = e.target.files?.[0];
              e.target.value = "";
              if (!selected) return;
              if (!["image/png","image/jpeg","image/webp"].includes(selected.type)) {
                setError("Choose a PNG, JPEG or WebP photo."); return;
              }
              if (selected.size > 2 * 1024 * 1024) { setError("Choose a photo of 2 MB or less."); return; }
              setError("");
              setFile(selected);
            }} />
        </label>
        {photo && <button type="button" className="btn btn-ghost" onClick={() => setPhoto(null)}>Remove</button>}
      </div>
    </div>
    <label>Username<input type="text" autoComplete="off" value={name} maxLength={120} required
      onChange={e => { setName(e.target.value); setError(""); }} /></label>
    <div className="account-email"><Icon name="lock" size={16} /><div><b>Institutional email</b>
      <span>{profile.email || "No email on file"}</span></div></div>
    <button type="submit" className="btn btn-primary modal-submit" disabled={!changed}>Save changes</button>
  </form>;

  return <Modal title={panel === "edit" ? "Edit profile" : "Account settings"} close={close}>
    {error && <p className="login-error-banner" role="alert">{error}</p>}
    {panel === "edit" ? editor : <div className="account-preferences">
      <details name="account-section">
        <summary><Icon name="user" size={18} />Edit profile<Icon name="chevron" size={16} /></summary>
        {editor}
      </details>
      <details name="account-section">
        <summary><Icon name="shield" size={18} />Security<Icon name="chevron" size={16} /></summary>
        <AccountSecurity auth={auth} />
      </details>
      <label className="settings-toggle-row"><Icon name="clock" size={18} />Clock format
        <select value={profile.clock24 ? "24" : "12"} onChange={event => {
          setError(save({clock24:event.target.value === "24"}) ? "" : storageError);
        }}>
          <option value="12">12-hour</option><option value="24">24-hour</option>
        </select>
      </label>
      <label className="settings-toggle-row"><Icon name="moon" size={18} />Dark mode
        <input type="checkbox" checked={dark} onChange={toggleTheme} />
      </label>
    </div>}
    {file && <CropPhoto file={file} cancel={() => setFile(undefined)}
      apply={value => {setPhoto(value);setFile(undefined);}} />}
    {confirm && <Modal title="Save profile changes?" close={() => setConfirm(false)} secondary>
      <p>Your {nameChanged && photoChanged ? "username and photo" :
        nameChanged ? "username" : "photo"} will be updated on this device.</p>
      <div className="account-buttons">
        <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={() => {
          setConfirm(false);
          if (!cleaned || !changed) return;
          if (save({...(nameChanged ? {name:cleaned} : {}), ...(photoChanged ? {photo} : {})})) close();
          else setError(storageError);
        }}>Save</button>
      </div>
    </Modal>}
  </Modal>;
}
