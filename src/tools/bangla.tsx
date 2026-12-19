import React from 'react';
import { HeroResizer } from './resize';
import { Ticks } from '../components';

const BN_CARDS: [string, string, string][] = [
  ['ছবি রিসাইজ — চাকরির আবেদন', '300×300 px, 100KB-এর নিচে। Teletalk, BPSC, NTRCA form-এর ঠিক মাপ।', '/bn/job-photo-resizer'],
  ['স্বাক্ষর রিসাইজ', '300×80 px, 60KB-এর নিচে। কাগজের পেছনটা সাদা করে দেওয়া হয়।', '/bn/signature-resizer'],
  ['ছবি কমপ্রেস 100KB', 'যেকোনো ছবি 100KB-এর নিচে নামান, quality যতটা রাখা যায় রেখে।', '/bn/compress-image-to-100kb'],
  ['ছবি আর স্বাক্ষর একসাথে', 'দুটোই এক page-এ তৈরি করে এক ZIP-এ download করুন।', '/job-photo-and-signature'],
  ['Passport size ছবি', '45×55 mm ঠিক মাপে, print করার sheet-সহ।', '/passport-size-photo-maker'],
  ['PDF কমপ্রেস', 'বড় PDF ছোট করুন — scan করা document-এর জন্য সবচেয়ে কাজের।', '/compress-pdf'],
  ['PDF merge', 'অনেকগুলো PDF এক ফাইলে জোড়া দিন।', '/merge-pdf'],
  ['ছবি থেকে লেখা (OCR)', 'Screenshot বা ছবি থেকে বাংলা/English লেখা বের করুন।', '/image-to-text'],
  ['QR code তৈরি', 'Link বা নম্বর দিয়ে QR code বানিয়ে PNG download করুন।', '/qr-code-generator'],
];

/** Bangla home: same resizer, Bangla copy, links into BN + EN tools. */
export function BnHome() {
  return (<>
    <section className="hero">
      <div className="vtext" aria-hidden="true">正確なサイズ、正確な容量</div>
      <div>
        <span className="badge">ঠিক মাপ · ঠিক KB · সম্পূর্ণ free</span>
        <h1>Form যে মাপ চায়, ছবি <span className="hl">ঠিক সেই মাপে</span> করুন।</h1>
        <p className="lede">চাকরির আবেদনে 300×300 ছবি 100KB-এর নিচে লাগবে? স্বাক্ষর 300×80? Preset বেছে ছবি দিন, download করুন। ছবি আপনার ফোনেই থাকে — কোথাও upload হয় না, sign-up-ও লাগে না।</p>
        <HeroResizer bn />
        <Ticks />
      </div>
      <div>
        <div className="enso" aria-hidden="true">
          <div className="ring"><div className="core"><b>300×300</b><span>চাকরির ছবি · 100 KB-এর নিচে</span><span className="jp">正確</span></div></div>
        </div>
        <div className="spec">
          <div><span>চাকরির ছবি (Teletalk / BPSC)</span><b>300×300 px · &lt;100 KB</b></div>
          <div><span>স্বাক্ষর</span><b>300×80 px · &lt;60 KB</b></div>
          <div><span>Passport ছবি</span><b>45×55 mm · print sheet</b></div>
          <div><span>ঠিক KB-তে কমপ্রেস</span><b>100 / 50 / 20 KB</b></div>
        </div>
      </div>
    </section>
    <section className="tools">
      <div className="tools-head"><h2>সব tool</h2><span>সব free · Upload হয় না</span></div>
      <div className="rows">
        {BN_CARDS.map(([name, desc, href], i) => (
          <a className="trow" key={href + name} href={href}>
            <span className="kanji">{['一','二','三','四','五','六','七','八','九'][i]}</span>
            <h3>{name}</h3>
            <p>{desc}</p>
            <i>→</i>
          </a>
        ))}
      </div>
    </section>
    <section className="section">
      <h2>কেন এই site <span>ভালো</span></h2>
      <div className="howto">
        <p>বেশিরভাগ photo site-এ ছবি তাদের server-এ upload করতে হয়, তারপর line-এ দাঁড়িয়ে থাকতে হয়, শেষে daily limit। এখানে সব কাজ আপনার নিজের browser-এই হয় — অপেক্ষা নেই, আর আপনার ছবি ফোনের বাইরে যায়ই না।</p>
        <p>প্রতিটা tool হিসাব করে ঠিক মাপ দেয়: 300×300 চাইলে 300×300-ই পাবেন, 100KB-এর নিচে চাইলে তার নিচেই থাকবে — প্রতিবার। AI-এর আন্দাজ নয়, তাই blur বা ভুল মাপের ঝামেলা নেই।</p>
        <p>English version: <a href="/" style={{ textDecoration: 'underline' }}>PhotoResizeX in English</a></p>
      </div>
    </section>
  </>);
}
