import React, { useEffect, useRef, useState } from 'react';
import {
  Dropzone, usePhoto, ResultPreview, makeResult, PhotoMeta, ErrorBox,
  CropStage, useCropState, kbNote, CustomSizeFields, sizeError, kbError, type Result,
} from '../components';
import { encodeUnderKB, renderCropCanvas, downloadBlob, type CropState, type LoadedImage } from '../core/image';
import { makeZip } from '../core/zip';

/**
 * BD form presets. Checked Dec 2026: Teletalk circulars, BPSC (BCS +
 * non-cadre help page) and NTRCA all ask the SAME standard spec — photo
 * 300×300 JPG under 100KB, signature 300×80 JPG under 60KB. University
 * admission varies by university (many use the same standard; some differ),
 * so that preset is labelled "standard" and tells users to check their
 * circular. No differing specs are invented.
 */
export interface FormPreset {
  id: string;
  label: string;
  photo: { w: number; h: number; kb: number };
  signature: { w: number; h: number; kb: number };
  note: string;
}

const STANDARD = {
  photo: { w: 300, h: 300, kb: 100 },
  signature: { w: 300, h: 80, kb: 60 },
};

export const FORM_PRESETS: FormPreset[] = [
  {
    id: 'teletalk', label: 'Teletalk job', ...STANDARD,
    note: 'Teletalk circulars ask: colour photo 300×300 px JPG under 100KB, signature 300×80 px JPG under 60KB.',
  },
  {
    id: 'bpsc', label: 'BPSC / BCS', ...STANDARD,
    note: 'BPSC asks the same standard spec: photo 300×300 px under 100KB, signature 300×80 px under 60KB (recent colour photo, black ink on white paper).',
  },
  {
    id: 'ntrca', label: 'NTRCA', ...STANDARD,
    note: 'NTRCA asks the same standard spec: photo 300×300 px under 100KB, signature 300×80 px under 60KB.',
  },
  {
    id: 'admission', label: 'University admission', ...STANDARD,
    note: 'Standard admission spec (many universities): photo 300×300 px under 100KB, signature 300×80 px under 60KB. Universities vary — always check your own admission circular; if it asks a different size, use the photo resizer on the home page.',
  },
];

export function FormPresetPicker({ preset, setPreset }: {
  preset: FormPreset; setPreset: (p: FormPreset) => void;
}) {
  return (
    <div className="presetbox">
      <div className="presetlabel">Which form?</div>
      <div className="chips" style={{ marginTop: 8 }}>
        {FORM_PRESETS.map(p => (
          <button key={p.id} type="button" aria-pressed={preset.id === p.id}
            className={'chip' + (preset.id === p.id ? ' on' : '')}
            onClick={() => setPreset(p)}>{p.label}</button>
        ))}
      </div>
      <p className="note" role="status">{preset.note}</p>
    </div>
  );
}

async function renderSpec(
  photo: LoadedImage, spec: { w: number; h: number; kb: number },
  crop: CropState, cleanWhite: boolean, filename: string, noun: string,
): Promise<Result> {
  const canvas = renderCropCanvas(photo, spec.w, spec.h, crop, { contain: cleanWhite, cleanWhite });
  const out = await encodeUnderKB(canvas, spec.kb);
  return makeResult(out.blob, filename,
    `${noun}: ${out.width}×${out.height} px JPG, under ${spec.kb}KB`,
    kbNote(out.blob.size, spec.kb, photo.size));
}

/** One half of the combined tool (photo or signature). */
function SpecHalf({ title, bangla, spec, cleanWhite, noun, filename, presetLabel, result, setResult, register }: {
  title: string; bangla: string;
  spec: { w: number; h: number; kb: number };
  cleanWhite?: boolean; noun: string; filename: string; presetLabel: string;
  result: Result | null; setResult: (r: Result | null) => void;
  register: (fn: (() => Promise<Result>) | null) => void;
}) {
  const { photo, previewUrl, error, busy, load } = usePhoto();
  const [useCustom, setUseCustom] = useState(false);
  const [custom, setCustom] = useState({ w: spec.w, h: spec.h, kb: spec.kb });
  const eff = useCustom ? custom : spec;
  const customErr = useCustom ? (sizeError(eff.w, eff.h) || kbError(eff.kb)) : '';
  const cropW = Math.min(8000, Math.max(10, eff.w || 10));
  const cropH = Math.min(8000, Math.max(10, eff.h || 10));
  const effFilename = useCustom
    ? filename.replace(/-\d+x\d+\.jpg$/, `-${eff.w}x${eff.h}.jpg`) : filename;
  const { crop, setCrop, resetCrop } = useCropState(photo, cropW, cropH, cleanWhite ? 0.5 : 0.35, cleanWhite);
  const [working, setWorking] = useState(false);

  // A new form preset means back to that form's standard spec.
  useEffect(() => { setUseCustom(false); }, [presetLabel]);

  const run = async () => {
    if (!photo || customErr) return;
    setWorking(true);
    try {
      setResult(await renderSpec(photo, eff, crop, !!cleanWhite, effFilename, noun));
    } finally { setWorking(false); }
  };

  // Register the current render so the parent's "Make both" uses exactly
  // the framing on screen.
  useEffect(() => {
    register(photo && !customErr
      ? () => renderSpec(photo, eff, crop, !!cleanWhite, effFilename, noun) : null);
  });

  return (
    <div className="half">
      <h3 className="half-title">{title} <span>{bangla}</span></h3>
      <p className="sub">{useCustom ? 'Custom size' : `Exact spec for ${presetLabel}`}: <strong>{eff.w}×{eff.h} px, JPG, under {eff.kb}KB</strong>
        {cleanWhite ? ', back made white' : ''}.</p>
      <div className="chips" style={{ marginTop: 10 }}>
        <button type="button" aria-pressed={useCustom}
          className={'chip' + (useCustom ? ' on' : '')}
          onClick={() => { if (!useCustom) setCustom({ w: spec.w, h: spec.h, kb: spec.kb }); setUseCustom(v => !v); setResult(null); }}>
          Custom size</button>
      </div>
      {useCustom && (
        <div className="controls">
          <CustomSizeFields w={custom.w} h={custom.h} kb={custom.kb}
            onW={v => setCustom(c => ({ ...c, w: v }))}
            onH={v => setCustom(c => ({ ...c, h: v }))}
            onKb={v => setCustom(c => ({ ...c, kb: v }))} />
          <ErrorBox error={customErr} />
        </div>
      )}
      <div style={{ marginTop: 14 }}>
        <Dropzone noPaste title={`Drop your ${noun} here`}
          hint={cleanWhite
            ? 'Sign on white paper. Take a photo. Put it here.'
            : 'JPG, PNG, WebP or iPhone photo. Your photo stays on your phone.'}
          onFiles={files => { setResult(null); load(files); }} />
      </div>
      {busy && <p className="note">{busy}</p>}
      <ErrorBox error={error} />
      {photo && (<>
        <PhotoMeta photo={photo} />
        <CropStage photo={photo} w={cropW} h={cropH} crop={crop} setCrop={setCrop} resetCrop={resetCrop}
          contain={cleanWhite} cleanWhite={cleanWhite} kbLimit={eff.kb} previewUrl={previewUrl} />
        <button className="btn" disabled={working || !!customErr} onClick={run}>
          {working ? 'Working…' : `Make ${eff.w}×${eff.h} ${noun}`}
        </button>
      </>)}
      {result && <ResultPreview result={result} />}
    </div>
  );
}

/** Photo + signature together — the whole form upload in one page. */
export function JobPhotoAndSignature() {
  const [preset, setPreset] = useState(FORM_PRESETS[0]);
  const [photoResult, setPhotoResult] = useState<Result | null>(null);
  const [sigResult, setSigResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const [zipNote, setZipNote] = useState('');
  const renderers = useRef<Record<string, (() => Promise<Result>) | null>>({ photo: null, signature: null });

  const changePreset = (p: FormPreset) => {
    setPreset(p);
    setPhotoResult(null); setSigResult(null); setZipNote('');
  };

  const makeBoth = async (): Promise<[Result, Result] | null> => {
    if (!renderers.current.photo || !renderers.current.signature) return null;
    setWorking(true);
    try {
      const [p, s] = await Promise.all([renderers.current.photo(), renderers.current.signature()]);
      setPhotoResult(p); setSigResult(s);
      return [p, s];
    } finally { setWorking(false); }
  };

  const downloadBoth = async () => {
    const pair = photoResult && sigResult ? [photoResult, sigResult] as [Result, Result] : await makeBoth();
    if (!pair) return;
    const zip = await makeZip([
      { name: pair[0].filename, blob: pair[0].blob },
      { name: pair[1].filename, blob: pair[1].blob },
    ]);
    downloadBlob(zip, 'job-photo-and-signature.zip');
    setZipNote('Done ✓ Photo and signature are in one ZIP file.');
  };

  return (
    <div className="panel">
      <h2>Photo + signature, together</h2>
      <p className="sub">ছবি আর স্বাক্ষর একসাথে — the two uploads every form asks for, made in one place.</p>
      <FormPresetPicker preset={preset} setPreset={changePreset} />
      <SpecHalf title="1 · Photo" bangla="ছবি" spec={preset.photo} noun="photo"
        filename={`job-photo-${preset.photo.w}x${preset.photo.h}.jpg`}
        presetLabel={preset.label} result={photoResult} setResult={setPhotoResult}
        register={fn => { renderers.current.photo = fn; }} />
      <SpecHalf title="2 · Signature" bangla="স্বাক্ষর" spec={preset.signature} cleanWhite noun="signature"
        filename={`signature-${preset.signature.w}x${preset.signature.h}.jpg`}
        presetLabel={preset.label} result={sigResult} setResult={setSigResult}
        register={fn => { renderers.current.signature = fn; }} />
      <div className="bothbox">
        <button className="btn" disabled={working} onClick={makeBoth}>
          {working ? 'Working…' : 'Make both'}
        </button>
        <button className="btn ghost" disabled={working} onClick={downloadBoth}>
          Download both (ZIP)
        </button>
        <p className="note">Add both files above first. Each result also has its own download button.</p>
        {zipNote && <div className="done" role="status">{zipNote}</div>}
      </div>
    </div>
  );
}
