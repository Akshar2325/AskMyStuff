// Draws the data of tree.py. The text comes in as data and is never read as Typst code.
#let file = json(bytes(sys.inputs.at("file")))
#let ink = rgb("#1b1f2a")
#let quiet = rgb("#5d6473")
#let hair = rgb("#d9dce2")
#let yellow = rgb("#ffd84d")

#set document(title: file.title, author: "AskMyStuff")
#set page(
  paper: "a4",
  margin: (x: 24mm, top: 24mm, bottom: 22mm),
  footer: context {
    set text(8pt, fill: quiet)
    file.footer
    h(1fr)
    counter(page).display("1 / 1", both: true)
  },
)
#set text(
  font: ("Libertinus Serif", "Noto Serif", "Noto Serif Devanagari", "Noto Sans Devanagari", "Noto Serif Gujarati", "Noto Sans Gujarati", "Noto Serif CJK SC", "Noto Sans CJK SC", "Noto Serif CJK JP"),
  size: 11pt, fill: ink, lang: file.lang, hyphenate: true,
)
#set par(leading: 0.72em, spacing: 1.1em)
#set list(indent: 0.4em, body-indent: 0.6em)
#set enum(indent: 0.4em, body-indent: 0.6em)
#show heading: set block(above: 1.6em, below: 0.8em, sticky: true)
#show heading.where(level: 1): set text(17pt)
#show heading.where(level: 2): set text(14pt)
#show heading.where(level: 3): set text(12pt)
#show raw: set text(9.5pt)

#let say(words) = for word in words {
  if word.kind == "bold" { strong(say(word.words)) }
  else if word.kind == "italic" { emph(say(word.words)) }
  else if word.kind == "struck" { strike(say(word.words)) }
  else if word.kind == "code" { raw(word.text) }
  else if word.kind == "break" { linebreak() }
  else if word.kind == "source" {
    h(1pt)
    box(fill: yellow, inset: (x: 2.2pt), outset: (y: 1.6pt), radius: 1.5pt, text(7.5pt, word.text))
  }
  else { word.text }
}

#let draw(blocks) = for block-data in blocks {
  let kind = block-data.kind
  if kind == "heading" { heading(level: block-data.level, say(block-data.words)) }
  else if kind == "paragraph" { par(say(block-data.words)) }
  else if kind == "list" {
    let items = block-data.items.map(item => draw(item))
    if block-data.ordered { enum(start: block-data.start, ..items) } else { list(..items) }
  }
  else if kind == "quote" {
    block(inset: (left: 1em), stroke: (left: 2pt + yellow), draw(block-data.blocks))
  }
  else if kind == "code" {
    block(fill: rgb("#f5f6f8"), inset: 9pt, radius: 3pt, width: 100%, raw(block-data.text, block: true))
  }
  else if kind == "picture" {
    // Never larger than the page, and a small one is not blown up.
    layout(size => {
      let picture = image(bytes(block-data.svg), format: "svg")
      let natural = measure(picture)
      let scale = calc.min(1, size.width / natural.width, 200mm / natural.height)
      align(center, image(bytes(block-data.svg), format: "svg", width: natural.width * scale))
    })
  }
  else if kind == "line" { line(length: 100%, stroke: 0.5pt + hair) }
  else if kind == "table" {
    let rows = block-data.rows
    let columns = calc.max(1, ..rows.map(row => row.len()))
    set text(9.5pt)
    set par(leading: 0.55em)
    show table.cell.where(y: 0): strong
    table(
      columns: columns, inset: (x: 6pt, y: 5pt), align: left,
      stroke: (x, y) => (bottom: if y == 0 { 1pt + ink } else { 0.5pt + hair }),
      table.header(..rows.first().map(cell => say(cell))),
      ..rows.slice(1).map(row => row.map(cell => say(cell)) + (columns - row.len()) * ([],)).flatten(),
    )
  }
}

#block(below: 1.8em)[
  #set par(leading: 0.5em)
  #text(23pt, weight: "bold", file.title)
  #v(-0.5em)
  #rect(width: 34mm, height: 2.2mm, fill: yellow)
]
#draw(file.blocks)

#if file.sources.len() > 0 {
  v(1.2em)
  line(length: 100%, stroke: 0.8pt + ink)
  text(12pt, weight: "bold", file.sources_title)
  set text(9.5pt)
  for source in file.sources {
    grid(columns: (1.6em, 1fr), gutter: 0.4em, say(((kind: "source", text: source.number),)), source.text)
  }
}
