import { formatCurrency } from "@/lib/utils/formatters";
import { toR2ImageUrl } from "@/lib/utils/media-url";

// URL regex to detect image links
const IMAGE_URL_REGEX =
  /https?:\/\/[^\s<>"]+\.(jpg|jpeg|png|gif|bmp|webp|svg)/gi;

/** USD amounts in chat HTML from the server often use 1 or 4+ fraction digits; normalize to two. */
export function normalizeDollarAmountsInChatHtml(html: string): string {
  if (!html) return html;
  return html.replace(/\$[\d,]+(?:\.\d+)?/g, (token) => {
    const n = parseFloat(token.slice(1).replace(/,/g, ""));
    return Number.isFinite(n) ? formatCurrency(n) : token;
  });
}

// Check if a URL points to an image
export const isImageUrl = (url: string | null | undefined): boolean => {
  if (!url) return false;
  const imageExtensions = [
    ".jpg",
    ".jpeg",
    ".png",
    ".gif",
    ".bmp",
    ".webp",
    ".svg",
  ];
  const lowerUrl = url.toLowerCase();
  return imageExtensions.some((ext) => lowerUrl.includes(ext));
};

// Extract image URLs from text
export const extractImageUrls = (text: string | null | undefined): string[] => {
  if (!text) return [];
  const matches = text.match(IMAGE_URL_REGEX);
  return matches || [];
};

/**
 * Every plausible URL for a chat image, deduped, in preference order.
 *
 * A message can carry its image in two independent places: the backend `file`
 * field and a URL embedded in the message text. Either can be the stale one —
 * the backend has been seen to rewrite `file` to a path that does not resolve,
 * while the text still holds the URL the upload actually returned. Committing
 * to just the first candidate is what produced "Failed to load image" on
 * messages whose text was perfectly loadable.
 *
 * Each Cloudinary delivery URL is offered in both its R2-rewritten and original
 * forms, because an asset may still live on either side of the migration.
 */
export const chatImageCandidates = (message: {
  fileUrl?: string;
  text: string | null | undefined;
  renderAsText?: boolean;
}): string[] => {
  const embedded = message.renderAsText ? [] : extractImageUrls(message.text);
  const candidates: string[] = [];

  for (const url of [message.fileUrl, ...embedded]) {
    if (!url) continue;
    for (const candidate of [toR2ImageUrl(url), url]) {
      if (candidate && !candidates.includes(candidate)) candidates.push(candidate);
    }
  }

  return candidates.filter(isImageUrl);
};

// HTML tag regex
const HTML_TAG_REGEX = /<\/?[a-z][^>]*>/i;

export const hasHtmlContent = (value: string | null | undefined): boolean => {
  if (!value) return false;
  return HTML_TAG_REGEX.test(value);
};

// Convert plain text URLs to clickable links
export const linkifyText = (text: string): string => {
  if (!text) return text;
  const urlRegex = /(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+)/gi;
  return text.replace(urlRegex, (url) => {
    const href = url.startsWith("http") ? url : `https://${url}`;
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });
};

/**
 * Strip HTML tags for preview text (SSR-safe fallback when document is unavailable)
 *
 * Memoised because it is the single hottest function in the chat render path.
 * Every classifier (`isAutoMessage`, `isPurchaseNotification`,
 * `isPrizeWheelMessage`, `isKycVerificationMessage`, `parseTransactionMessage`)
 * strips the same message text, and each row is classified twice per render —
 * once in the parent list and again inside the bubble — plus once more on the
 * *previous* message to decide whether to show an avatar. That worked out to
 * roughly nineteen HTML parses per row per render; with this cache the same text
 * is parsed once and every later call is a map lookup.
 */
const stripHtmlCache = new Map<string, string>();
const STRIP_HTML_CACHE_MAX = 500;

const stripHtmlUncached = (html: string): string => {
  if (!html) return "";
  if (typeof DOMParser !== "undefined") {
    // DOMParser parses without executing scripts and, unlike assigning
    // `innerHTML` to a detached element, does not initiate network requests for
    // resources such as `<img src>`. This input is player-authored, so a
    // classification pass must never be able to fire a request.
    try {
      const parsed = new DOMParser().parseFromString(html, "text/html");
      return parsed.body?.textContent || parsed.documentElement?.textContent || "";
    } catch {
      // Fall through to the regex strip below.
    }
  }
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
};

export const stripHtml = (html: string): string => {
  if (!html) return "";

  const cached = stripHtmlCache.get(html);
  if (cached !== undefined) return cached;

  const stripped = stripHtmlUncached(html);

  // Bounded so a long session cannot grow without limit. Clearing wholesale is
  // O(1) and keeps the hot path free of reordering bookkeeping.
  if (stripHtmlCache.size >= STRIP_HTML_CACHE_MAX) stripHtmlCache.clear();
  stripHtmlCache.set(html, stripped);

  return stripped;
};

/** Test-only: drop the memo so a suite can assert on fresh computation. */
export function clearStripHtmlCache() {
  stripHtmlCache.clear();
}

/**
 * Informal signup-bonus chat (e.g. "Added 20 signup bonus for u") — regular bubble.
 * Ledger-style copy (amount + "added as Sign Up Bonus", Balance:/Credits:/Winnings:) stays a transaction card.
 */
function isSignupBonusChatCopy(message: { text: string }): boolean {
  if (!message.text) return false;
  const plain = stripHtml(message.text);
  if (
    !/sign[\s-]?up bonus/i.test(plain) &&
    !/sign[\s-]?up bonus/i.test(message.text)
  ) {
    return false;
  }
  const lower = plain.toLowerCase();
  if (
    /\bbalance\s*:/i.test(lower) ||
    /\bcredits?\s*:/i.test(lower) ||
    /winnings?\s*:/i.test(lower)
  ) {
    return false;
  }
  if (/\$[\d,]+\.?\d*\s+added as\s+sign[\s-]?up bonus/i.test(plain)) {
    return false;
  }
  return true;
}

/**
 * Structural marker for ledger copy generated by the chat backend.
 *
 * Every ledger entry states the resulting balance ("Balance: $62.00",
 * "New Game Balance: $20.00", "Credits: $5.00") next to a short action phrase.
 * Matching that shape — instead of adding one regex per backend sentence — is
 * why new wording like "$20.00 balance transfer completed." or "$200.00 added to
 * your balance." still renders as a transaction card, and it keeps the three
 * classifiers (`isPurchaseNotification`, `isAutoMessage`,
 * `parseTransactionMessage`) from disagreeing about the same message.
 *
 * Player chat stays out because both halves are required: an amount followed by
 * a ledger verb, *and* an explicit balance line. "someone cashed out my
 * winnings" has neither.
 */
const LEDGER_BALANCE_LINE =
  /\b(?:new game balance|game balance|balance|credits?|winnings?)\s*:\s*\$?\s*[\d,]+/i;

const LEDGER_ACTION_PATTERNS = [
  // "$20.00 added to your balance", "$5.00 has been credited"
  /\$[\d,]+(?:\.\d+)?\s+(?:has been\s+|was\s+)?(?:added|deducted|credited|debited|recharged|redeemed|transferred|withdrawn|removed)\b/i,
  // "Added to your credit balance" style copy without a leading amount
  /\b(?:added|deducted|credited|debited)\s+(?:to|from)\s+your\b/i,
  // "$20.00 balance transfer completed."
  /\b(?:balance transfer|transfer completed|transfer successful)\b/i,
  /\bwon from\s+(?:the\s+)?(?:prize wheel|roulette)\b/i,
];

/** True when copy has the shape of a backend ledger entry (amount + balance). */
export const isLedgerTransactionCopy = (message: { text: string }): boolean => {
  if (!message.text) return false;
  const plain = stripHtml(message.text).toLowerCase();
  if (!LEDGER_BALANCE_LINE.test(plain)) return false;
  return LEDGER_ACTION_PATTERNS.some((pattern) => pattern.test(plain));
};

/**
 * Remove "Winnings: …" lines from server chat templates (single-balance product).
 * Handles HTML `<br>` blocks and plain newlines.
 */
export function stripWinningsLineFromChatMessage(text: string): string {
  if (!text) return text;
  let s = text;
  s = s.replace(/(?:<br\s*\/?>\s*)+Winnings?\s*:\s*<b>[\s\S]*?<\/b>/gi, "");
  s = s.replace(/(?:<br\s*\/?>\s*)+Winnings?\s*:\s*[^<\n]+/gi, "");
  s = s.replace(
    /^Winnings?\s*:\s*<b>[\s\S]*?<\/b>\s*(?:<br\s*\/?>\s*)?/gim,
    "",
  );
  s = s.replace(/\r?\n\s*Winnings?\s*:\s*[^\n\r]*/gi, "");
  s = s.replace(/(?:<br\s*\/?>\s*)+$/gi, "");
  return s.trim();
}

/**
 * Show "Balance:" instead of server "Credits:" / "Credit balance:" in chat UI.
 */
export function relabelCreditsToBalanceInChatMessage(text: string): string {
  if (!text) return text;
  let s = text;
  s = s.replace(/<b>\s*Credits?\s*:\s*<\/b>/gi, "<b>Balance:</b>");
  s = s.replace(/\b[Cc]redit\s+[Bb]alance\s*:/g, "Balance:");
  s = s.replace(/\bCredits?\s*:/gi, "Balance:");
  return s;
}

/** Strip winnings line + relabel credits→balance for any rendered chat HTML. */
export function prepareChatMessageHtmlForDisplay(text: string): string {
  return normalizeDollarAmountsInChatHtml(
    relabelCreditsToBalanceInChatMessage(
      stripWinningsLineFromChatMessage(text),
    ),
  );
}

// Message HTML content classes
export const MESSAGE_HTML_CONTENT_CLASS = {
  admin:
    "min-w-0 max-w-full text-[13px] md:text-sm leading-relaxed break-words [overflow-wrap:anywhere] [&_a]:text-primary [&_a]:underline hover:[&_a]:text-primary/80 [&_p]:mb-2 last:[&_p]:mb-0 [&_ul]:list-disc [&_ul]:ml-4 [&_ol]:list-decimal [&_ol]:ml-4",
  player:
    "min-w-0 max-w-full text-[13px] md:text-sm leading-relaxed break-words [overflow-wrap:anywhere] [&_a]:text-white [&_a]:underline hover:[&_a]:text-white/80 text-white [&_p]:mb-2 last:[&_p]:mb-0 [&_ul]:list-disc [&_ul]:ml-4 [&_ol]:list-decimal [&_ol]:ml-4",
};

// Format a date for display (actual date only, e.g., "Jan 15, 2025")
export const formatMessageDate = (dateString: string): string => {
  const date = new Date(dateString);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
};

/**
 * Automated lucky-draw win copy, e.g.
 * "$100.00 won from Weekly Lucky Draw (place 1). Prize credit is pending."
 * "$100.00 won from Monthly Lucky Draw (place 1). Balance: $1432.20"
 */
const LUCKY_DRAW_WIN_RE =
  /(?:\$[\d,]+(?:\.\d+)?\s+won from|won\s+\$[\d,]+(?:\.\d+)?\s+from)\s+(?:the\s+)?(?:weekly\s+|monthly\s+)?lucky\s*draws?\b/i;

function plainLuckyDrawText(text: string): string {
  return stripHtml(text)
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lucky draw prize credit (pending or posted to balance). */
export const isLuckyDrawMessage = (message: {
  text: string;
  type?: string;
}): boolean => {
  const messageTypeLower = message.type?.toLowerCase() ?? "";
  if (
    messageTypeLower.includes("lucky_draw") ||
    messageTypeLower === "lucky_draw_notification"
  ) {
    return true;
  }
  if (!message.text) return false;
  return LUCKY_DRAW_WIN_RE.test(plainLuckyDrawText(message.text));
};

/** Prize wheel / roulette auto chat (daily bonus, spin wins, balance prizes). */
export const isPrizeWheelMessage = (message: {
  text: string;
  type?: string;
}): boolean => {
  if (!message.text) return false;

  const textWithoutHtml = stripHtml(message.text).toLowerCase().trim();
  const textWithHtml = message.text.toLowerCase();

  const prizeWheelPatterns = [
    /won from (?:the\s+)?(?:prize\s*wheel|roulette(?:\s+wheel)?)/i,
    /spin(?:s)? added as daily bonus/i,
    /spin(?:s)? (?:added|deducted) (?:to|from) (?:your )?(?:prize\s*wheel|roulette)/i,
    /(?:prize\s*wheel|roulette) (?:balance|spin)/i,
    /spin(?:s)? won from (?:the\s+)?(?:prize\s*wheel|roulette)/i,
    /(?:prize|reward):\s*(?:\$\d|(?:\d+\s*)?respin|try\s*again|free\s*spin)/i,
    /\d+\s*spin(?:s)?\s+won\b/i,
    /try\s*again.*(?:spin|wheel|roulette)/i,
    /free\s*respin/i,
  ];

  const messageTypeLower = message.type?.toLowerCase() ?? "";
  if (
    messageTypeLower === "roulette" ||
    messageTypeLower.includes("roulette") ||
    messageTypeLower.includes("prize_wheel") ||
    messageTypeLower === "spin_reward" ||
    messageTypeLower === "prize_wheel_notification"
  ) {
    return true;
  }

  return prizeWheelPatterns.some(
    (pattern) => pattern.test(textWithHtml) || pattern.test(textWithoutHtml),
  );
};

// Check if a message is a purchase notification (should be displayed centered)
export const isPurchaseNotification = (message: {
  text: string;
  type?: string;
  sender?: string;
  userId?: number;
}): boolean => {
  if (!message.text) return false;
  if (isSignupBonusChatCopy(message)) return false;
  if (isLuckyDrawMessage(message)) return false;

  // Strip HTML tags for pattern matching
  const textWithoutHtml = stripHtml(message.text).toLowerCase().trim();
  const textWithHtml = message.text.toLowerCase();

  // Check for purchase notification patterns
  const purchasePatterns = [
    /you successfully purchased/i,
    /purchased via/i,
    /purchased \(credited by admin\)/i,
    /credited by admin/i,
    /\$[\d,]+\.?\d*\s+added as\s+sign[\s-]?up bonus/i,
    /sign[\s-]?up bonus[\s\S]{0,240}\bbalance\s*:/i,
    /sign[\s-]?up bonus[\s\S]{0,240}\bcredits?\s*:/i,
    /sign[\s-]?up bonus[\s\S]{0,240}\bwinnings?\s*:/i,
    /earned a referral bonus/i,
    /referral bonus[\s\S]{0,240}\bbalance\s*:/i,
    /referral bonus[\s\S]{0,240}\bcredits?\s*:/i,
    /made a first deposit of\s*\$[\d,]+\.?\d*[\s\S]{0,160}referral bonus/i,
    // Do not match colloquial "cashed out" in player chat (e.g. "someone cashed out my winnings")
    /successfully cashed out/i,
    /cashed out via/i,
    /recharged to/i,
    /redeemed from/i,
    /added to your (credit|winning) balance/i,
    /deducted from your (credit|winning) balance/i,
    /credits:.*winnings:/i,
    /credits.*winnings/i,
  ];

  // Ledger copy that no individual pattern above covers ("balance transfer
  // completed", "added to your balance") still has the amount + balance shape.
  const matchesLedgerCopy = isLedgerTransactionCopy(message);

  // Check if message type indicates it's a purchase notification
  const messageTypeLower = message.type?.toLowerCase();
  if (
    messageTypeLower === "purchase_notification" ||
    messageTypeLower === "balanceupdated"
  ) {
    // For balanceupdated, check if it looks like a purchase or balance display
    if (messageTypeLower === "balanceupdated") {
      return (
        matchesLedgerCopy ||
        purchasePatterns.some(
          (pattern) =>
            pattern.test(textWithHtml) || pattern.test(textWithoutHtml),
        )
      );
    }
    return true;
  }

  // Check if text matches purchase notification patterns (check both HTML and plain text)
  return (
    matchesLedgerCopy ||
    purchasePatterns.some(
      (pattern) => pattern.test(textWithHtml) || pattern.test(textWithoutHtml),
    )
  );
};

/** Binpay KYC prompt or identity-verification status update in chat. */
export type BinpayVerificationKind = "prompt" | "approved" | "rejected" | "pending" | "status";

// Special "Identity Verification" card: only when verification is completed/approved.
// Prompts, pending, rejected, and casual mentions render as normal messages.
export const isKycVerificationMessage = (message: {
  text: string;
  type?: string;
}): boolean => {
  if (!message.text) return false;
  return getBinpayVerificationKind(message) === "approved";
};

export const getBinpayVerificationKind = (message: {
  text: string;
}): BinpayVerificationKind => {
  const text = stripHtml(message.text || "").toLowerCase();
  // Require real system copy — bare "was approved" matches casual chat
  // e.g. "wtf thought it was approved now it's rejected??"
  if (
    /(?:identity )?verification has been approved|identity verification was approved|you can now continue with eligible(?:\s+binpay)?\s+purchases|eligible binpay/.test(
      text,
    )
  ) {
    return "approved";
  }
  if (
    /(?:identity )?verification was not approved|verification was rejected|identity verification was rejected/.test(
      text,
    )
  ) {
    return "rejected";
  }
  if (
    /has been submitted|is under review|being reviewed|check back for updates/.test(
      text,
    )
  ) {
    return "pending";
  }
  if (
    /complete your kyc|verify kyc|kyc verification|proceed with your/.test(text)
  ) {
    return "prompt";
  }
  return "status";
};

export interface KycMessageParsed {
  link: string | null;
  bodyText: string;
  kind: BinpayVerificationKind;
}

// Extract KYC link and body text (without the link) for Binpay KYC messages
export const parseKycMessage = (message: {
  text: string;
}): KycMessageParsed => {
  const result: KycMessageParsed = {
    link: null,
    bodyText: "",
    kind: "status",
  };
  if (!message.text) return result;

  result.kind = getBinpayVerificationKind(message);

  // Extract first <a href="..."> from HTML
  const hrefMatch = message.text.match(/<a\s+href=["']([^"']+)["'][^>]*>/i);
  if (hrefMatch?.[1]) {
    result.link = hrefMatch[1].trim();
  } else {
    // Fallback: first https URL in text
    const urlMatch = message.text.match(/https?:\/\/[^\s<>"']+/i);
    if (urlMatch) result.link = urlMatch[0].trim();
  }

  // Body: strip <a> tags (keep text between tags), then strip other HTML for display
  const body = message.text
    .replace(/<a\s+href=["'][^"']*["'][^>]*>([^<]*)<\/a>/gi, "") // Remove anchor but we show button instead
    .replace(/<br\s*\/?>/gi, "\n")
    .trim();
  const bodyText = stripHtml(body)
    .replace(/^\s*\*?binpay\*?\s*/i, "")
    .replace(/\beligible\s+binpay\s+purchases\b/gi, "eligible purchases")
    .replace(/\bbinpay\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
  result.bodyText = bodyText;
  return result;
};

/**
 * Remove heading from automated messages (e.g., "Recharge", "Redeem")
 * Removes the first line or bold tag that contains common automated message headings
 */
export const removeAutomatedMessageHeading = (text: string): string => {
  if (!text) return text;

  let cleanedText = text;

  // Remove HTML bold heading tags at the start (e.g., <b>Recharge</b> or <b>Redeem</b>)
  // This handles cases like: <b>Recharge</b><br />You successfully recharged...
  // We only remove it if it matches known keywords or is followed by a line break AND doesn't look like an amount
  cleanedText = cleanedText.replace(
    /^<b>(recharge|redeem|balance\s+updated|transaction|system|auto|notification)<\/b>\s*(<br\s*\/?>)?\s*/i,
    "",
  );

  // Remove standalone bold tags at the start ONLY if followed by a line break
  // This ensures we don't remove <b>$5</b> at the start of a sentence
  cleanedText = cleanedText.replace(/^<b>[^<]+<\/b>\s*(<br\s*\/?>)+\s*/i, "");

  // Remove plain text headings at the start of a line (case-insensitive, multiline)
  // This handles cases like: Recharge\nYou successfully recharged...
  cleanedText = cleanedText.replace(
    /^(recharge|redeem|balance\s+updated|transaction|system|auto|notification):?\s*$/im,
    "",
  );

  // Remove any leading line breaks, whitespace, or HTML breaks
  cleanedText = cleanedText.replace(/^(<br\s*\/?>|\s|\n)+/i, "");

  // Clean up any excessive line breaks (more than 2 consecutive)
  cleanedText = cleanedText.replace(/(<br\s*\/?>\s*){3,}/gi, "<br /><br />");

  return cleanedText.trim();
};

// Check if a message is an auto/system message (not sent by staff)
export const isAutoMessage = (message: {
  text: string;
  type?: string;
  sender?: string;
  userId?: number;
}): boolean => {
  if (!message.text) return false;
  if (isSignupBonusChatCopy(message)) return false;

  // Strip HTML tags for pattern matching
  const textWithoutHtml = stripHtml(message.text).toLowerCase().trim();
  const textWithHtml = message.text.toLowerCase();

  // Check for auto message patterns in the text (works with or without HTML)
  const autoPatterns = [
    /<b>recharge<\/b>/i,
    /^recharge$/i, // Only exact "recharge" word, not "purchased"
    /successfully recharged/i, // But not "successfully purchased"
    /\$[\d,]+\.?\d*\s+added as\s+sign[\s-]?up bonus/i,
    /sign[\s-]?up bonus[\s\S]{0,240}\bbalance\s*:/i,
    /sign[\s-]?up bonus[\s\S]{0,240}\bcredits?\s*:/i,
    /sign[\s-]?up bonus[\s\S]{0,240}\bwinnings?\s*:/i,
    /^system:/i,
    /^auto:/i,
    /^notification:/i,
    /transaction (completed|pending|failed)/i,
    /^balance updated$/i, // Only exact phrase, not in purchase messages
    // Manual balance operations (both credit and winning)
    /added to your (credit|winning) balance/i,
    /deducted from your (credit|winning) balance/i,
    /manual top-up/i,
    /manual withdraw/i,
  ];

  // Don't treat purchase / prize wheel / lucky draw / Binpay verification as auto messages - they have their own handlers
  if (
    isPurchaseNotification(message) ||
    isPrizeWheelMessage(message) ||
    isLuckyDrawMessage(message) ||
    isKycVerificationMessage(message)
  ) {
    return false;
  }

  // Check if message type indicates it's an auto message
  const autoTypes = [
    "system",
    "auto",
    "notification",
    "recharge",
    "transaction",
    "balance_update",
  ];
  const messageTypeLower = message.type?.toLowerCase();
  if (
    messageTypeLower &&
    autoTypes.includes(messageTypeLower) &&
    messageTypeLower !== "balanceupdated"
  ) {
    return true;
  }

  // For balanceUpdated type messages, check if they're manual balance operations
  // (credit or winning balance manual top-up/withdraw)
  if (
    messageTypeLower === "balanceupdated" ||
    messageTypeLower === "balance_updated"
  ) {
    const hasManualBalanceOperation =
      textWithoutHtml.includes("added to your credit balance") ||
      textWithoutHtml.includes("deducted from your credit balance") ||
      textWithoutHtml.includes("added to your winning balance") ||
      textWithoutHtml.includes("deducted from your winning balance") ||
      textWithHtml.includes("manual top-up") ||
      textWithHtml.includes("manual withdraw");

    // If it's a manual balance operation, treat it as an auto message
    if (hasManualBalanceOperation || isLedgerTransactionCopy(message)) {
      return true;
    }

    // Otherwise, don't treat balanceUpdated messages as auto messages
    return false;
  }

  // A missing `userId` is NOT evidence that a message is automated. The player
  // list builds its previews from a bare `{ text }` object, so every customer
  // message arrived here with `userId === undefined` and was rendered as a
  // system transaction card (heading stripped, `Winnings:` line deleted,
  // amounts recoloured). An explicit `0` is a real system marker, so only that
  // is honoured; everything else falls through to the pattern check below,
  // which decides based on what the text actually says.
  if (
    message.userId === 0 &&
    !isPurchaseNotification(message) &&
    !isPrizeWheelMessage(message) &&
    !isLuckyDrawMessage(message)
  ) {
    return true;
  }

  // Check if text matches auto message patterns (check both HTML and plain text)
  return (
    isLedgerTransactionCopy(message) ||
    autoPatterns.some(
      (pattern) => pattern.test(textWithHtml) || pattern.test(textWithoutHtml),
    )
  );
};

/**
 * Parses transaction message text to extract transaction details
 */
interface TransactionDetails {
  type:
    | "credit_purchase"
    | "cashout"
    | "credit_added"
    | "credit_deducted"
    | "winning_added"
    | "winning_deducted"
    | "recharge"
    | "redeem"
    | "balance_transfer"
    | "prize_wheel"
    | "lucky_draw"
    | null;
  amount: string | null;
  credits: string | null;
  winnings: string | null;
  gameName: string | null;
  paymentMethod: string | null;
  bonusAmount?: string | null;
}

export const parseTransactionMessage = (
  text: string,
  messageType?: string,
  operationType?: "increase" | "decrease" | null,
): TransactionDetails => {
  const result: TransactionDetails = {
    type: null,
    amount: null,
    credits: null,
    winnings: null,
    gameName: null,
    paymentMethod: null,
  };

  if (!text) return result;

  // Check message type first - if it's a balance update, prioritize manual operations
  const isBalanceUpdate =
    messageType?.toLowerCase() === "balanceupdated" ||
    messageType?.toLowerCase() === "balance_updated";

  // Strip HTML tags for parsing
  const cleanText = stripHtml(text).toLowerCase();
  const originalText = text;

  // Extract amount - look for $X patterns, prioritizing amounts in the main message
  // Handle HTML tags like "<b>$10</b>"
  const amountPatterns = [
    /<b>[\s\$]*([\d,]+\.?\d*)[\s\$]*<\/b>/i, // <b>$10</b>
    /\$([\d,]+\.?\d*)/g, // $5, $5.00, $1,234.56
    /([\d,]+\.?\d*)\s*(?:credit|dollar|usd)/gi, // 5 credit, 5 dollars
  ];

  for (const pattern of amountPatterns) {
    let match;
    if (pattern.global) {
      // Use matchAll for global patterns
      const matches = originalText.matchAll(pattern);
      match = matches.next().value;
    } else {
      // Use match for non-global patterns
      match = originalText.match(pattern);
    }

    if (match) {
      const value =
        match[1]?.replace(/,/g, "") || match[0]?.replace(/[$,<>b\/\s]/gi, "");
      if (value && !isNaN(parseFloat(value))) {
        result.amount = value;
        break;
      }
    }
  }

  // Extract credits balance - handle HTML tags like "Credits: <b>$109.20</b>"
  const creditsPatterns = [
    /credits?[:\s]*(?:<[^>]+>)*\$?([\d,]+\.?\d*)(?:<\/[^>]+>)*/i,
    /credits?[:\s]*<b>[\s\$]*([\d,]+\.?\d*)[\s\$]*<\/b>/i,
    /credits?[:\s]*\$?([\d,]+\.?\d*)/i,
    /credit\s+balance[:\s]*(?:<[^>]+>)*\$?([\d,]+\.?\d*)(?:<\/[^>]+>)*/i,
  ];

  for (const pattern of creditsPatterns) {
    const match = originalText.match(pattern);
    if (match && match[1]) {
      const value = match[1].replace(/,/g, "");
      if (value && !isNaN(parseFloat(value))) {
        result.credits = value;
        break;
      }
    }
  }

  // Extract winnings balance - handle HTML tags like "Winnings: <b>$28.00</b>"
  const winningsPatterns = [
    /winnings?[:\s]*(?:<[^>]+>)*\$?([\d,]+\.?\d*)(?:<\/[^>]+>)*/i,
    /winnings?[:\s]*<b>[\s\$]*([\d,]+\.?\d*)[\s\$]*<\/b>/i,
    /winnings?[:\s]*\$?([\d,]+\.?\d*)/i,
    /winning\s+balance[:\s]*(?:<[^>]+>)*\$?([\d,]+\.?\d*)(?:<\/[^>]+>)*/i,
  ];

  for (const pattern of winningsPatterns) {
    const match = originalText.match(pattern);
    if (match && match[1]) {
      const value = match[1].replace(/,/g, "");
      if (value && !isNaN(parseFloat(value))) {
        result.winnings = value;
        break;
      }
    }
  }

  // Extract bonus amount
  const bonusPatterns = [
    /with\s+[\s\$]*([\d,]+\.?\d*)\s*bonus/i,
    /bonus[:\s]*[\s\$]*([\d,]+\.?\d*)/i,
    /<b>[\s\$]*([\d,]+\.?\d*)[\s\$]*<\/b>\s*bonus/i,
  ];

  for (const pattern of bonusPatterns) {
    const match = originalText.match(pattern);
    if (match && match[1]) {
      const value = match[1].replace(/,/g, "");
      if (value && !isNaN(parseFloat(value))) {
        result.bonusAmount = value;
        break;
      }
    }
  }

  // Extract game name (for recharge/redeem) - look for "to {Game Name}" or "from {Game Name}"
  const gamePatterns = [
    /(?:to|from)\s+((?:<[^>]+>|[^\n<])+?)(?:\s*(?:\.<br|\.<|<\/|<br|$))/i,
    /(?:to|from)\s+([A-Z][^.\n<]+?)(?:\.|$|<br)/i, // Capitalized game names
  ];

  for (const pattern of gamePatterns) {
    const match = originalText.match(pattern);
    if (match && match[1]) {
      let gameName = stripHtml(match[1]).trim();
      // Remove trailing period if captured
      if (gameName.endsWith(".")) {
        gameName = gameName.slice(0, -1);
      }
      // Only accept if it looks like a game name (not just a number or single word)
      if (gameName.length > 1 && !/^\d+$/.test(gameName)) {
        result.gameName = gameName;
        break;
      }
    }
  }

  // Extract payment method (for purchase) - look for "via {Payment Method}"
  const paymentPatterns = [
    /via\s+<b>([^<]+)<\/b>/i,
    /via\s+([\w\s]+?)(?:\.|$|<br)/i,
  ];

  for (const pattern of paymentPatterns) {
    const match = originalText.match(pattern);
    if (match && match[1]) {
      const method = stripHtml(match[1]).trim().replace(/\.+$/, "");
      if (method && method.length > 1 && !/^\d+$/.test(method)) {
        result.paymentMethod = method;
        break;
      }
    }
  }

  // Determine transaction type based on text patterns (order matters - more specific first)

  // Rule 1: Always check for specific automated transaction keywords first
  if (isLuckyDrawMessage({ text, type: messageType })) {
    result.type = "lucky_draw";
  } else if (cleanText.includes("credited by admin")) {
    result.type = "credit_added";
  } else if (
    cleanText.includes("earned a referral bonus") ||
    /referral bonus[\s\S]{0,240}\bbalance\s*:/.test(cleanText) ||
    /made a first deposit of\s*\$[\d,]+\.?\d*[\s\S]{0,160}referral bonus/.test(
      cleanText,
    )
  ) {
    result.type = "credit_added";
  } else if (
    cleanText.includes("successfully cashed out") ||
    cleanText.includes("cashed out via")
  ) {
    result.type = "cashout";
  } else if (
    cleanText.includes("successfully purchased") ||
    cleanText.includes("purchased via") ||
    (cleanText.includes("purchased") && cleanText.includes("credit"))
  ) {
    result.type = "credit_purchase";
  } else if (
    cleanText.includes("successfully recharged") ||
    cleanText.includes("recharged")
  ) {
    result.type = "recharge";
  } else if (
    cleanText.includes("successfully redeemed") ||
    cleanText.includes("redeemed")
  ) {
    result.type = "redeem";
  } else if (
    /won from (?:the\s+)?(?:prize wheel|roulette)/.test(cleanText) ||
    cleanText.includes("added as daily bonus") ||
    /(?:prize wheel|roulette) balance/.test(cleanText) ||
    /spin(?:s)? (?:added|deducted) (?:to|from) (?:your )?(?:prize wheel|roulette)/.test(
      cleanText,
    ) ||
    (/prize\s*:/.test(cleanText) &&
      /(?:respin|try again|free spin)/.test(cleanText))
  ) {
    result.type = "prize_wheel";
  }
  // Rule 2: Balance moved between the player's own balances (admin transfer).
  // Checked before the generic balance-update rule so the card is labelled as
  // a transfer rather than a plain credit.
  else if (
    cleanText.includes("balance transfer") ||
    /\btransfer completed\b/.test(cleanText)
  ) {
    result.type = "balance_transfer";
  }
  // Rule 3: Handle manual operations or generic balance updates
  else if (
    isBalanceUpdate ||
    cleanText.includes("added to your") ||
    cleanText.includes("deducted from your") ||
    operationType
  ) {
    // Check for deduction indicators
    const hasDeductionIndicators =
      operationType === "decrease" ||
      cleanText.includes("deducted") ||
      cleanText.includes("withdraw") ||
      cleanText.includes("decrease") ||
      cleanText.includes("minus") ||
      cleanText.includes("remove") ||
      cleanText.includes("subtract");

    if (hasDeductionIndicators) {
      result.type = cleanText.includes("winning")
        ? "winning_deducted"
        : "credit_deducted";
    } else {
      result.type = cleanText.includes("winning")
        ? "winning_added"
        : "credit_added";
    }
  }

  return result;
};

/** UI color bucket for ledger / transaction chat cards. */
export type TransactionVisualKind =
  | "purchase"
  | "withdraw"
  | "recharge"
  | "redeem"
  | "prize_wheel"
  | "lucky_draw"
  | "manual";

export function transactionTypeToVisualKind(
  type: TransactionDetails["type"],
): TransactionVisualKind {
  switch (type) {
    case "credit_purchase":
      return "purchase";
    case "cashout":
      return "withdraw";
    case "recharge":
      return "recharge";
    case "redeem":
      return "redeem";
    case "prize_wheel":
      return "prize_wheel";
    case "lucky_draw":
      return "lucky_draw";
    case "balance_transfer":
      // Money moved between the player's own balances: neutral manual tint.
      return "manual";
    default:
      return "manual";
  }
}

/** Bold amount / label accent in transaction HTML. */
export function getTransactionTextColorClass(
  kind: TransactionVisualKind,
): string {
  switch (kind) {
    case "purchase":
      return "text-green-600 dark:text-green-400";
    case "withdraw":
      return "text-red-600 dark:text-red-400";
    case "recharge":
      return "text-purple-600 dark:text-purple-400";
    case "redeem":
      return "text-orange-600 dark:text-orange-400";
    case "prize_wheel":
      return "text-amber-600 dark:text-amber-400";
    case "lucky_draw":
      return "text-green-600 dark:text-green-400";
    default:
      return "text-purple-600 dark:text-purple-400";
  }
}

/** Centered transaction card tint on admin chat. */
export function getTransactionCardClass(kind: TransactionVisualKind): string {
  switch (kind) {
    case "purchase":
      return "bg-green-500/10 border-green-500/30";
    case "withdraw":
      return "bg-red-500/10 border-red-500/30";
    case "recharge":
      return "bg-purple-500/10 border-purple-500/30";
    case "redeem":
      return "bg-orange-500/10 border-orange-500/30";
    case "prize_wheel":
      return "bg-amber-500/10 border-amber-500/30";
    case "lucky_draw":
      return "bg-green-500/10 border-green-500/30";
    default:
      return "bg-purple-500/10 border-purple-500/30";
  }
}

/**
 * Formats a transaction message according to the specified format.
 * Now simplified to show the message as it appears from the source,
 * only applying color to bolded elements.
 */
export const formatTransactionMessage = (
  message: {
    text: string;
    userBalance?: string;
    winningBalance?: string;
    type?: string;
    operationType?: "increase" | "decrease" | null;
    bonusAmount?: string | null;
    paymentMethod?: string | null;
  },
  /**
   * Pre-parsed details, when the caller already has them.
   *
   * The bubble parses the message to pick a card tint and then called this
   * function, which parsed the same text all over again (~20 `String.match`
   * calls plus two more HTML strips). Passing the result through removes that
   * second pass entirely.
   */
  precomputedDetails?: TransactionDetails,
): string => {
  if (!message.text) return "";

  // Remove automated headings like "Recharge" or "Redeem" as requested
  const textWithoutHeading = prepareChatMessageHtmlForDisplay(
    removeAutomatedMessageHeading(message.text),
  );

  const details =
    precomputedDetails ??
    parseTransactionMessage(message.text, message.type, message.operationType);
  const visualKind = transactionTypeToVisualKind(details.type);
  const colorClass = getTransactionTextColorClass(visualKind);
  const boldClass = `text-[0.92em] font-bold ${colorClass}`;

  // Unbold labels before wrapping amounts so "Balance:" stays plain while $ amounts get color
  let unboldLabels = textWithoutHeading.replace(
    /<b>\s*((?:New Game )?(?:Balance:|Credits:|Winnings:))\s*<\/b>/gi,
    "$1",
  );

  // Lucky-draw wins often arrive as plain sentences. Give them the same
  // amount tint and Balance line break as the other ledger cards.
  if (details.type === "lucky_draw") {
    unboldLabels = unboldLabels.replace(
      /([^\n>])\s+(Balance:)/gi,
      "$1<br />$2",
    );
    if (!/<b[\s>]/i.test(unboldLabels)) {
      unboldLabels = unboldLabels.replace(
        /\$[\d,]+\.\d{2}/g,
        (amount) => `<b>${amount}</b>`,
      );
    }
  }

  return unboldLabels.replace(
    /<b>(.*?)<\/b>/g,
    `<b class="${boldClass}">$1</b>`,
  );
};

/** One decode pass so a stored `&lt;b&gt;$20&lt;/b&gt;` can still be coloured. */
function decodeChatEntities(text: string): string {
  if (!/&(?:lt|gt|amp|quot|#39);/i.test(text)) return text;
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/**
 * Colour for an automated chat-list line.
 *
 * The list stores a plain sentence (`$50.00 purchased via Card`), with the
 * `<b>` tags already removed, so colouring those tags never showed up.
 * The whole preview uses the same hue as the thread card. Ordinary chat
 * returns null and stays gray.
 */
export function automatedSidebarPreviewClass(text: string): string | null {
  if (!text) return null;
  const decoded = decodeChatEntities(text);
  const message = { text: decoded };

  if (
    isAutoMessage(message) ||
    isPurchaseNotification(message) ||
    isPrizeWheelMessage(message) ||
    isLuckyDrawMessage(message)
  ) {
    const details = parseTransactionMessage(decoded);
    return getTransactionTextColorClass(
      transactionTypeToVisualKind(details.type),
    );
  }

  switch (getBinpayVerificationKind(message)) {
    case "approved":
      return "text-emerald-600 dark:text-emerald-400";
    case "rejected":
      return "text-red-600 dark:text-red-400";
    case "pending":
    case "prompt":
      return "text-amber-600 dark:text-amber-400";
    default:
      return null;
  }
}
