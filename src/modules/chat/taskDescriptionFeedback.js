const CATEGORY_GUIDANCE = {
  IT_SUPPORT: {
    vaguePattern: /\b(?:not working|broken|fix (?:it|my (?:computer|pc|laptop|phone|device))|help me|need help)\b/i,
    detailPattern: /\b(?:wifi|wi-fi|internet|network|error(?: message| code)?|code \w+|crash(?:es|ed)?|blue screen|freeze(?:s|d)?|slow|screen is (?:black|blank|flickering)|battery|overheat(?:s|ing)?|keyboard|mouse|won't boot|won't start|shuts? down|disconnects?|restarts?|fails? to (?:connect|load|open|start))\b/i,
    missingDetails:
      'Please add the device type or model and operating system, what happens (including any error message), when it started, and what you have already tried.',
  },
  HOME_REPAIR: {
    vaguePattern: /\b(?:not working|broken|fix (?:it|this)|something is wrong|help me|need help)\b/i,
    detailPattern: /\b(?:leak(?:s|ing)?|clog(?:ged|ging)?|install|replace|repair|won't close|won't latch|crack(?:ed)?|measurements?|water damage|short circuit|sparks?)\b/i,
    missingDetails:
      'Please identify the item or area, describe the issue or requested work, mention relevant measurements or materials, and say when the work can be done.',
  },
  DELIVERY: {
    vaguePattern: /\b(?:deliver (?:it|this|something)|pick (?:it|this) up|send (?:it|this)|help me|need help)\b/i,
    detailPattern: /\bfrom\b.{2,80}\bto\b|\b(?:pickup|pick-up|drop-off|fragile|same-day|before \d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i,
    missingDetails:
      'Please say what needs to be delivered, the pickup and drop-off locations, approximate size or weight, and any handling or timing requirements.',
  },
  CLEANING: {
    vaguePattern: /\b(?:clean (?:it|this|everything)|needs? cleaning|help me|need help)\b/i,
    detailPattern: /\b(?:deep clean|move-out|move out|stain(?:s|ed)?|mold|mould|grease|carpet shampoo|window washing|square meters?|sq ?m|m²)\b/i,
    missingDetails:
      'Please identify the rooms or areas, the type of cleaning needed, approximate size, and whether cleaning supplies are provided.',
  },
  MOVING: {
    vaguePattern: /\b(?:move (?:it|this|everything|my stuff)|help me move|need help)\b/i,
    detailPattern: /\bfrom\b.{2,80}\bto\b|\b(?:floor|stairs|elevator|lift|truck|van|moving house|packing|boxes)\b/i,
    missingDetails:
      'Please list the main items, pickup and destination locations, floors or stair/elevator access, and whether packing or a vehicle is needed.',
  },
  TUTORING: {
    vaguePattern: /\b(?:teach me|help me learn|help with school|need a tutor|help me|need help)\b/i,
    detailPattern: /\b(?:algebra|geometry|calculus|essay|exam|grade \d+|year \d+|beginner|intermediate|advanced|curriculum|topic|conversation practice|test preparation)\b/i,
    missingDetails:
      'Please specify the subject and topic, learner level or grade, learning goal, and preferred lesson format or schedule.',
  },
  PERSONAL_ASSISTANT: {
    vaguePattern: /\b(?:help me|need help|do some tasks|run errands|assist me)\b/i,
    detailPattern: /\b(?:appointment|schedule|calendar|errand|shopping list|book .{2,40}|reservation|research .{2,40}|email .{2,40}|organize|organise|documents?|event|specific task)\b/i,
    missingDetails:
      'Please list the specific tasks, expected outcome, timing, location or tools needed, and any constraints the assistant should know.',
  },
  OTHER: {
    vaguePattern: /\b(?:help me|need help|fix it|do this|sort it out|something is wrong)\b/i,
    detailPattern: /\b(?:need|please|deliver|install|repair|write|design|build|create|clean|move|teach|organize|organise|specific|because|so that)\b/i,
    missingDetails:
      'Please explain the exact work needed, what a successful result looks like, and any important constraints or timing.',
  },
};

const GENERIC_REQUEST_PATTERN =
  /\b(?:help me|need help|fix it|fix this|not working|doesn't work|does not work|broken|do this|sort it out|something is wrong)\b/i;

function getDescriptionGuidance({ title, category }) {
  const combinedText = `${title} ${category}`.toLowerCase();
  return CATEGORY_GUIDANCE[category] ||
    (/\b(?:computer|laptop|phone|software|wifi|wi-fi|printer|technical|it support)\b/i.test(combinedText)
      ? CATEGORY_GUIDANCE.IT_SUPPORT
      : CATEGORY_GUIDANCE.OTHER);
}

function reviewTaskDescription({ title, category, description }) {
  const normalizedTitle = String(title || '').trim();
  const normalizedCategory = String(category || '').trim().toUpperCase();
  const originalDescription = String(description || '').trim();
  const combinedText = `${normalizedTitle} ${originalDescription}`;
  const guidance = getDescriptionGuidance({
    title: normalizedTitle,
    category: normalizedCategory,
  });
  const hasSpecificDetail = guidance.detailPattern.test(combinedText);
  const isVague =
    (!hasSpecificDetail && guidance.vaguePattern.test(combinedText)) ||
    (!hasSpecificDetail && GENERIC_REQUEST_PATTERN.test(combinedText));

  if (!isVague) {
    return {
      isVague: false,
      feedback: '',
      suggestedDescription: originalDescription,
    };
  }

  return {
    isVague: true,
    feedback: 'This request is too general for a provider to estimate confidently. Add the details below that apply.',
    suggestedDescription: `${originalDescription}\n\n${guidance.missingDetails}`,
  };
}

module.exports = {
  reviewTaskDescription,
};
