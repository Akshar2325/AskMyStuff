/** The pages that can be read on the landing page, in book order. The same text is in the sample files people can try. */
export type PilePage = {
  question: string;
  answer: string;
  file: string;
  place: string;
  title: string;
  before: string[];
  heading: string;
  /** The paragraph that holds the answer, split around the highlighted line. */
  lead: string;
  line: string;
  rest: string;
  after: string[];
};

export const PILE: PilePage[] = [
  {
    question: "When do I get my deposit back?",
    answer: "Within 21 days of the end of the tenancy, with a written list of any deductions.",
    file: "rental-agreement.pdf",
    place: "Page 1, Deposit",
    title: "Rental agreement",
    before: [
      "The rent is 1,450 per month, due on the first day of each month by bank transfer.",
      "A payment that arrives more than five days late carries a late fee of 35.",
    ],
    heading: "4. Deposit",
    lead: "The deposit is held in a separate protected account.",
    line: "The landlord must return the deposit within 21 days of the end of the tenancy,",
    rest: "with a written list of any deductions.",
    after: [
      "The landlord may keep part of the deposit only for unpaid rent, damage beyond normal wear, or cleaning needed to return the flat to its original condition.",
      "The rent includes water and building maintenance. The tenant pays for electricity, gas and internet.",
    ],
  },
  {
    question: "Where does glycolysis happen?",
    answer: "In the cytoplasm. It does not need oxygen.",
    file: "biology-lecture-notes.docx",
    place: "Glycolysis",
    title: "Biology 201 lecture notes",
    before: [
      "Cell respiration is the process that releases energy from glucose and stores it in ATP.",
      "It happens in every living cell, all the time.",
    ],
    heading: "Glycolysis",
    lead: "",
    line: "Glycolysis takes place in the cytoplasm and does not need oxygen.",
    rest: "One molecule of glucose is split into two molecules of pyruvate.",
    after: [
      "The net gain from glycolysis is two ATP and two NADH for each glucose molecule. Four ATP are made, but two are spent in the first steps.",
      "Pyruvate moves into the mitochondrial matrix, where it loses a carbon as carbon dioxide.",
    ],
  },
  {
    question: "What happens when a webhook fails?",
    answer: "Fernhill tries again up to 8 times over 24 hours.",
    file: "fernhill-api-handbook.md",
    place: "Webhooks",
    title: "Fernhill API handbook",
    before: [
      "Errors use standard HTTP status codes. Status 409 means that the booking overlaps with another booking.",
      "Every error response has a request ID. Include it when you contact support.",
    ],
    heading: "Webhooks",
    lead: "Your endpoint must answer with status 200 within 10 seconds.",
    line: "If it does not, Fernhill tries again up to 8 times over 24 hours,",
    rest: "with longer waits each time.",
    after: [
      "Each webhook is signed with HMAC-SHA256 in the signature header.",
      "Each version is supported for 18 months after the next version is released.",
    ],
  },
  {
    question: "Can I keep a dog?",
    answer: "Yes, one small dog, with written permission and a pet deposit of 300.",
    file: "rental-agreement.pdf",
    place: "Page 2, Pets",
    title: "House rules",
    before: [
      "The rent includes water and building maintenance.",
      "The tenant must keep the heating at 12 degrees or higher from November to March.",
    ],
    heading: "6. Pets",
    lead: "",
    line: "The tenant may keep one cat or one small dog with written permission.",
    rest: "A pet deposit of 300 applies.",
    after: [
      "Reptiles and birds are not allowed in the building.",
      "The tenant must report any leak, electrical fault or broken lock within 24 hours of noticing it.",
    ],
  },
  {
    question: "What does rubisco do?",
    answer: "It is the enzyme that fixes carbon dioxide in the Calvin cycle.",
    file: "biology-lecture-notes.docx",
    place: "Photosynthesis",
    title: "Photosynthesis",
    before: [
      "Photosynthesis takes place in chloroplasts.",
      "Chlorophyll absorbs red and blue light most strongly and reflects green light.",
    ],
    heading: "The Calvin cycle",
    lead: "",
    line: "Rubisco is the enzyme that fixes carbon dioxide in the Calvin cycle.",
    rest: "It is slow, and it sometimes binds oxygen instead, which wastes energy.",
    after: [
      "The light-dependent reactions happen in the thylakoid membranes, and the Calvin cycle happens in the stroma.",
      "Lab reports are due by Friday at 5 pm.",
    ],
  },
];
