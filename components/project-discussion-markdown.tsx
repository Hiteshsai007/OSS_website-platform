import type { ReactNode } from "react";

type ProjectDiscussionMarkdownProps = {
  body: string;
  memberNames: Record<string, string>;
};

function renderInline(text: string, memberNames: Record<string, string>, prefix: string): ReactNode[] {
  const tokenPattern = /@\{([0-9a-f-]{36})\}|`([^`\n]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/gi;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let tokenIndex = 0;

  for (const match of text.matchAll(tokenPattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      nodes.push(text.slice(cursor, index));
    }

    const key = `${prefix}-${tokenIndex++}`;
    if (match[1]) {
      nodes.push(`@${memberNames[match[1].toLowerCase()] || "project member"}`);
    } else if (match[2]) {
      nodes.push(<code className="rounded bg-[var(--background)] px-1.5 py-0.5 font-mono text-[0.9em]" key={key}>{match[2]}</code>);
    } else if (match[3] && match[4]) {
      let href: string | null = null;
      try {
        const parsedUrl = new URL(match[4]);
        if (parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:") {
          href = parsedUrl.toString();
        }
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
      }
      nodes.push(href ? (
        <a
          className="text-[#56d364] underline underline-offset-2"
          href={href}
          key={key}
          rel="noopener noreferrer"
          target="_blank"
        >
          {match[3]}
        </a>
      ) : match[0]);
    } else if (match[5]) {
      nodes.push(<strong key={key}>{match[5]}</strong>);
    } else if (match[6]) {
      nodes.push(<em key={key}>{match[6]}</em>);
    }
    cursor = index + match[0].length;
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

export function ProjectDiscussionMarkdown({ body, memberNames }: ProjectDiscussionMarkdownProps) {
  const lines = body.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let index = 0;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push(
      <p className="whitespace-pre-wrap" key={`p-${index++}`}>
        {paragraph.map((line, lineIndex) => (
          <span key={`line-${lineIndex}`}>
            {lineIndex > 0 && <br />}
            {renderInline(line, memberNames, `p-${index}-${lineIndex}`)}
          </span>
        ))}
      </p>,
    );
    paragraph = [];
  };
  const flushList = () => {
    if (list.length === 0) return;
    blocks.push(
      <ul className="list-disc space-y-1 pl-6" key={`ul-${index++}`}>
        {list.map((line, lineIndex) => (
          <li key={`li-${lineIndex}`}>{renderInline(line, memberNames, `li-${index}-${lineIndex}`)}</li>
        ))}
      </ul>,
    );
    list = [];
  };

  while (index < lines.length) {
    const line = lines[index];
    if (/^```/.test(line)) {
      flushParagraph();
      flushList();
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index])) {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push(
        <pre className="overflow-x-auto rounded-md bg-[var(--background)] p-3 font-mono text-xs leading-5" key={`code-${index++}`}>
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const content = renderInline(heading[2], memberNames, `heading-${index}`);
      const headingClass = "text-base font-semibold";
      if (heading[1].length === 1) {
        blocks.push(<h3 className={headingClass} key={`h-${index++}`}>{content}</h3>);
      } else {
        blocks.push(<h4 className={headingClass} key={`h-${index++}`}>{content}</h4>);
      }
      continue;
    }

    const listItem = /^[-*]\s+(.+)$/.exec(line);
    if (listItem) {
      flushParagraph();
      list.push(listItem[1]);
      index += 1;
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      index += 1;
      continue;
    }

    flushList();
    paragraph.push(line);
    index += 1;
  }

  flushParagraph();
  flushList();

  return <div className="space-y-3 break-words text-sm leading-6">{blocks}</div>;
}
