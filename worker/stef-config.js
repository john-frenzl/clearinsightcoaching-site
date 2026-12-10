// Booking settings for Stef's discovery sessions (clearinsightcoaching.com/schedule).
// Change these and push to main to update what the calendar offers.
export const STEF = {
  // Booking turns on only when this is true AND the RESEND_API_KEY secret is set on the Worker.
  enabled: false,

  name: "Stef Frenzl",
  email: "sfrenzl@gmail.com",
  // Sender address on a domain verified in Resend.
  from: "ClearInsight Booking <booking@johnfrenzl.com>",

  sessionTitle: "Discovery Session with Stef Frenzl",
  durationMin: 30,
  bufferMin: 15, // gap kept free after each session
  timeZone: "America/Los_Angeles",
  // Weekly hours in Stef's time zone. 0 = Sunday ... 6 = Saturday.
  hours: {
    1: [["09:00", "16:00"]],
    2: [["09:00", "16:00"]],
    3: [["09:00", "16:00"]],
    4: [["09:00", "16:00"]],
  },
  minNoticeHours: 24,
  maxDaysAhead: 45,
  // Video link added to the invite, if Stef has a standing one.
  meetingUrl: "",
};
