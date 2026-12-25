import {
  CalendarTile,
  FormTile,
  GalleryTile,
  GoogleSheetTile,
  PdfTile,
  StickyNote,
  WhatsAppTile,
} from '@/components/mockups/scattered-tools';
import { Container, SectionHeading } from '@/components/ui';

export function ProblemSection() {
  return (
    <section id="problem" aria-labelledby="problem-title" className="py-20 sm:py-28">
      <Container>
        <SectionHeading id="problem-title" title="Most coaching runs on WhatsApp, spreadsheets and calendar reminders.">
          Plans sit in PDFs, check-ins in chats, fees in a sheet. Your client asks which workout is today, and you go
          looking for the right file.
        </SectionHeading>

        {/*
          The pile: balanced columns laid out by .tool-pile in globals.css, and
          scaled down as a whole on a phone. The drawn tiles are hidden from
          assistive tech and described in one sentence instead.
        */}
        <div
          role="img"
          aria-label="The tools coaching runs on today: a WhatsApp chat where a client asks which workout is today and the coach points to one of three PDFs, a Google Sheet of client fees with pending payments, a calendar full of client reminders, a phone gallery mixing meal photos, gym selfies and screenshots, a workout plan PDF, a check-in form and a sticky note of to-dos."
          className="tool-pile mt-12 sm:mt-16"
        >
          <div className="tool-pile-col">
            <WhatsAppTile className="-rotate-1" />
            <FormTile className="rotate-1" />
          </div>
          <div className="tool-pile-col tool-pile-col-wide">
            <GoogleSheetTile className="rotate-[0.6deg]" />
            <PdfTile className="-rotate-1" />
            <StickyNote className="ml-auto w-3/5 -rotate-2" />
          </div>
          <div className="tool-pile-col">
            <CalendarTile className="rotate-1" />
            <GalleryTile className="-rotate-1" />
          </div>
        </div>
      </Container>
    </section>
  );
}
