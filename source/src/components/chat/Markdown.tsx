"use client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Answer markdown: paragraphs, bold, lists, small scrollable tables, inline code. Links disabled. */
export default function Markdown({ text }: { text: string }) {
  return (
    <div className="answer-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children }) => <span>{children}</span>,
          img: () => null,
          table: ({ children }) => (
            <div className="table-wrap scroll-thin">
              <table>{children}</table>
            </div>
          ),
          h1: ({ children }) => <p className="font-semibold">{children}</p>,
          h2: ({ children }) => <p className="font-semibold">{children}</p>,
          h3: ({ children }) => <p className="font-semibold">{children}</p>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
