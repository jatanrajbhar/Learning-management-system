/**
 * Demo content for local development. Questions are written to be technically accurate as a
 * sample, but this is seed data — final course content is authored by faculty in ADMIN.
 * Code examples target modern JavaScript (ES2022+) and React 19.
 */

export interface SeedQuestion {
  prompt: string;
  options: [string, string, string, string];
  /** Index (0–3) of the correct option. */
  correct: 0 | 1 | 2 | 3;
  explanation: string;
}

export interface SeedSubChapter {
  title: string;
  summary: string;
  durationSec: number;
  questions: [SeedQuestion, SeedQuestion, SeedQuestion, SeedQuestion, SeedQuestion, SeedQuestion];
}

export interface SeedChapter {
  title: string;
  summary: string;
  subChapters: [SeedSubChapter, SeedSubChapter, SeedSubChapter];
}

export const DEMO_COURSE = {
  slug: 'full-stack-web-development',
  title: 'Full-Stack Web Development — Foundation',
  subtitle:
    'JavaScript, React, Node.js and SQL: from the language itself to a deployed full-stack application',
  description:
    'A structured course on building for the web end to end: how JavaScript really runs, how React renders components and manages state, and how a Node.js API, a relational database and a deployment pipeline fit together behind them. Each sub-chapter closes with a short test.',
  pricePaise: 1_499_900, // ₹14,999 including GST
  validityDays: 365,
};

export const DEMO_CHAPTERS: [SeedChapter, SeedChapter] = [
  {
    title: 'JavaScript essentials',
    summary: 'Values and types, functions and closures, and asynchronous code.',
    subChapters: [
      {
        title: 'Values, types and equality',
        summary: 'Primitives and objects, coercion, and why === is the default.',
        durationSec: 1260,
        questions: [
          {
            prompt: 'What does `typeof null` evaluate to in JavaScript?',
            options: ["'null'", "'object'", "'undefined'", "'number'"],
            correct: 1,
            explanation:
              '`typeof null` returns "object". It is a long-standing quirk of the language kept for backwards compatibility; check for null with `value === null`.',
          },
          {
            prompt: 'Which expression evaluates to `true`?',
            options: ["0 === '0'", 'null === undefined', "0 == ''", 'NaN === NaN'],
            correct: 2,
            explanation:
              'Loose equality coerces both sides: the empty string converts to 0, so `0 == \'\'` is true. Strict equality (===) never coerces, and NaN is not equal to anything, including itself.',
          },
          {
            prompt: 'Which of these is NOT a primitive type in JavaScript?',
            options: ['string', 'bigint', 'symbol', 'array'],
            correct: 3,
            explanation:
              'Arrays are objects (`typeof [] === "object"`). The primitives are string, number, bigint, boolean, undefined, symbol and null.',
          },
          {
            prompt: 'After `const user = { name: "Asha" }; user.name = "Ravi";`, what happens?',
            options: [
              'The property is updated; const only prevents reassigning the binding',
              'A TypeError is thrown because user is a constant',
              'The assignment is silently ignored',
              'A new object is created and assigned to user',
            ],
            correct: 0,
            explanation:
              '`const` makes the binding constant, not the value. The object it points to can still be mutated; use Object.freeze for a shallow read-only object.',
          },
          {
            prompt: 'What is the value of `[1, 2, 3].map(String)`?',
            options: ["['1', '2', '3']", '[1, 2, 3]', "'1,2,3'", 'undefined'],
            correct: 0,
            explanation:
              'String is called once per element and returns its string form, so map produces a new array of strings. The original array is unchanged.',
          },
          {
            prompt: 'Which value is truthy?',
            options: ['0', "''", '[]', 'null'],
            correct: 2,
            explanation:
              'Every object is truthy, including an empty array or an empty object. The falsy values are false, 0, -0, 0n, "", null, undefined and NaN.',
          },
        ],
      },
      {
        title: 'Functions, scope and closures',
        summary: 'Lexical scope, closures, and what `this` refers to.',
        durationSec: 1440,
        questions: [
          {
            prompt: 'A closure is best described as:',
            options: [
              'A function that has finished executing',
              'A function together with the variables of the scope it was created in',
              'A function with no parameters',
              'A function that is immediately invoked',
            ],
            correct: 1,
            explanation:
              'A closure is a function bundled with references to its surrounding lexical scope, so it can keep reading and updating those variables after the outer function returns.',
          },
          {
            prompt:
              'What is logged? `for (let i = 0; i < 3; i++) setTimeout(() => console.log(i));`',
            options: ['3, 3, 3', '0, 0, 0', '0, 1, 2', 'undefined three times'],
            correct: 2,
            explanation:
              '`let` creates a fresh binding of i for every iteration, so each callback closes over its own value. With `var` there is one shared binding and it would log 3, 3, 3.',
          },
          {
            prompt: 'How do arrow functions treat `this`?',
            options: [
              'They bind `this` to the global object',
              'They bind `this` to the function itself',
              'They take `this` from the object they are called on',
              'They have no own `this`; it is taken from the enclosing scope',
            ],
            correct: 3,
            explanation:
              'Arrow functions do not create their own `this`; it is resolved lexically, which is why they are convenient for callbacks inside methods.',
          },
          {
            prompt: 'What does hoisting mean for a `function` declaration?',
            options: [
              'The whole function can be called before the line where it is declared',
              'Only the name is hoisted; calling it early throws a ReferenceError',
              'It is moved to the end of the file',
              'It is executed as soon as the script loads',
            ],
            correct: 0,
            explanation:
              'Function declarations are hoisted with their body. `let`, `const` and class declarations are hoisted too, but sit in the temporal dead zone until their line runs.',
          },
          {
            prompt:
              'Given `const counter = (() => { let n = 0; return () => ++n; })();`, what does `counter()` return the third time it is called?',
            options: ['1', '0', '3', 'NaN'],
            correct: 2,
            explanation:
              'The immediately invoked function returns an inner function that closes over n. Each call increments the same n, so the third call returns 3.',
          },
          {
            prompt: 'A pure function is one that:',
            options: [
              'Has no parameters',
              'Returns the same output for the same input and has no side effects',
              'Is declared with the `function` keyword',
              'Always returns a promise',
            ],
            correct: 1,
            explanation:
              'Pure functions depend only on their arguments and change nothing outside themselves, which makes them easy to test and is the model React expects of components.',
          },
        ],
      },
      {
        title: 'Asynchronous JavaScript — promises and async/await',
        summary: 'The event loop, promises, and debugging async code.',
        durationSec: 1320,
        questions: [
          {
            prompt:
              'In what order are these logged? `console.log("A"); setTimeout(() => console.log("B")); Promise.resolve().then(() => console.log("C")); console.log("D");`',
            options: ['A, B, C, D', 'A, D, B, C', 'A, D, C, B', 'A, C, D, B'],
            correct: 2,
            explanation:
              'Synchronous code runs first (A, D). Then the microtask queue is drained (the promise callback, C) before the next macrotask from the timer queue (B).',
          },
          {
            prompt: 'What does an `async` function always return?',
            options: [
              'The value of its return statement, unwrapped',
              'A promise',
              'undefined',
              'A callback function',
            ],
            correct: 1,
            explanation:
              'An async function always returns a promise. A returned value resolves the promise; a thrown error rejects it.',
          },
          {
            prompt: 'Which runs three independent requests concurrently and waits for all of them?',
            options: [
              'Three `await fetch()` calls one after another',
              'A `for` loop with `await` inside',
              '`await Promise.all([fetch(a), fetch(b), fetch(c)])`',
              '`setTimeout` around each fetch',
            ],
            correct: 2,
            explanation:
              'Promise.all starts from promises that are already running and resolves when all of them do, or rejects as soon as one fails. Sequential awaits wait for each request before starting the next.',
          },
          {
            prompt: 'How should you handle a rejected promise inside an async function?',
            options: [
              'Wrap the await in try/catch',
              'Check the return value for null',
              'Use an if statement after the await',
              'Rejections cannot be handled inside async functions',
            ],
            correct: 0,
            explanation:
              'An awaited rejection is thrown at the await, so try/catch (or .catch on the promise) handles it. Unhandled rejections surface as errors in the console or crash a Node.js process.',
          },
          {
            prompt: 'Which states can a promise be in?',
            options: [
              'Open, closed and errored',
              'Waiting, running and done',
              'Started and stopped',
              'Pending, fulfilled and rejected',
            ],
            correct: 3,
            explanation:
              'A promise starts pending and settles exactly once, either fulfilled with a value or rejected with a reason.',
          },
          {
            prompt: 'Why does `const data = fetch(url).json()` fail?',
            options: [
              'fetch can only be used in Node.js',
              'fetch returns a promise, which has no json method; await the response first',
              'json() must be called before fetch',
              'The URL must be a URL object',
            ],
            correct: 1,
            explanation:
              'fetch resolves to a Response. Write `const res = await fetch(url); const data = await res.json();`, since json() also returns a promise.',
          },
        ],
      },
    ],
  },
  {
    title: 'React fundamentals',
    summary: 'Components and JSX, state, and effects.',
    subChapters: [
      {
        title: 'Components, JSX and props',
        summary: 'How React turns components into the DOM, and how data flows down.',
        durationSec: 1500,
        questions: [
          {
            prompt: 'JSX such as `<Button label="Save" />` is compiled to:',
            options: [
              'An HTML string',
              'A function call that creates a React element (a plain object)',
              'A DOM node created immediately',
              'A CSS class',
            ],
            correct: 1,
            explanation:
              'JSX compiles to calls such as `jsx(Button, { label: "Save" })`, which return lightweight element objects describing what to render. React creates or updates DOM nodes later.',
          },
          {
            prompt: 'Props passed to a component are:',
            options: [
              'Read-only inputs owned by the parent',
              'Local variables the component can freely mutate',
              'Global state shared by every component',
              'Only allowed to be strings',
            ],
            correct: 0,
            explanation:
              'Props flow one way, from parent to child. A component must not modify its props; to change what it shows, the parent passes new props or the component uses state.',
          },
          {
            prompt: 'Why does React warn when list items have no `key`?',
            options: [
              'Keys are required for CSS styling',
              'Without keys the list cannot render at all',
              'Keys let React match items between renders, so state and DOM nodes stay with the right item',
              'Keys make the list sort itself',
            ],
            correct: 2,
            explanation:
              'Keys give each item a stable identity. Using a stable id rather than the array index avoids state jumping between rows when items are inserted or reordered.',
          },
          {
            prompt: 'A component re-renders when:',
            options: [
              'Any variable anywhere in the app changes',
              'The browser window is resized',
              'Its file is saved',
              'Its state changes, or its parent re-renders',
            ],
            correct: 3,
            explanation:
              'Rendering is triggered by a state update in the component or an ancestor. Changing an ordinary variable does not cause a render.',
          },
          {
            prompt: 'What does `{items.length && <List items={items} />}` render when items is empty?',
            options: ['Nothing', 'The digit 0', 'An empty list', 'false'],
            correct: 1,
            explanation:
              'The expression evaluates to 0, and React renders numbers. Use `items.length > 0 &&` or a ternary to render nothing.',
          },
          {
            prompt: 'In React, the `children` prop contains:',
            options: [
              'Whatever is nested between the component’s opening and closing tags',
              'A list of the component’s child components’ state',
              'The DOM nodes the component created',
              'The component’s default props',
            ],
            correct: 0,
            explanation:
              'Content nested inside `<Card>…</Card>` arrives as `props.children`, which is how layout components wrap arbitrary content.',
          },
        ],
      },
      {
        title: 'State and the useState hook',
        summary: 'Declaring state, updating it immutably, and batched updates.',
        durationSec: 960,
        questions: [
          {
            prompt: 'What does `const [count, setCount] = useState(0)` return?',
            options: [
              'Two copies of the initial value',
              'A getter and a setter for a global variable',
              'The current state value and a function to update it',
              'A promise that resolves to the state',
            ],
            correct: 2,
            explanation:
              'useState returns a pair: the value for this render and a setter. Calling the setter schedules a re-render with the new value.',
          },
          {
            prompt:
              'Starting from 0, what is count after one click on a button whose handler calls `setCount(count + 1)` three times?',
            options: ['3', '0', '2', '1'],
            correct: 3,
            explanation:
              'Each call reads the same `count` from this render (0) and schedules 1. Use the updater form `setCount(c => c + 1)` to build on the pending value.',
          },
          {
            prompt: 'Which correctly adds an item to an array held in state?',
            options: [
              '`items.push(item); setItems(items);`',
              '`setItems([...items, item]);`',
              '`items[items.length] = item;`',
              '`setItems(items.concat).call(item);`',
            ],
            correct: 1,
            explanation:
              'State must be replaced, not mutated. Passing the same array reference after push means React sees no change and may skip the render.',
          },
          {
            prompt: 'Rules of hooks: where can `useState` be called?',
            options: [
              'Only at the top level of a component or a custom hook',
              'Inside loops and conditions, as long as the component renders',
              'In any JavaScript function',
              'Only inside useEffect',
            ],
            correct: 0,
            explanation:
              'React identifies hooks by call order, so they must be called unconditionally, in the same order, at the top level of components or custom hooks.',
          },
          {
            prompt: 'When should a piece of data NOT be kept in state?',
            options: [
              'When it changes in response to user input',
              'When the component needs to show it',
              'When it can be calculated from existing props or state during render',
              'When it is a number',
            ],
            correct: 2,
            explanation:
              'Derived values, such as a filtered list or a total, should be computed during render. Duplicating them in state invites the two copies drifting apart.',
          },
          {
            prompt: 'What is "lifting state up"?',
            options: [
              'Moving state into a global variable',
              'Moving shared state to the closest common parent and passing it down as props',
              'Storing state in localStorage',
              'Converting a function component to a class',
            ],
            correct: 1,
            explanation:
              'When two siblings need the same data, the common parent owns the state and passes the value and an update callback down to both.',
          },
        ],
      },
      {
        title: 'Effects and the useEffect dependency array',
        summary: 'Synchronising with the outside world, cleanup, and stale closures.',
        durationSec: 1380,
        questions: [
          {
            prompt: 'When does an effect with an empty dependency array `[]` run?',
            options: [
              'Before every render',
              'After every render',
              'Never',
              'After the first render (mount), with its cleanup on unmount',
            ],
            correct: 3,
            explanation:
              'An empty array means the effect depends on nothing that changes, so it runs once after mounting. In development Strict Mode React mounts twice to surface missing cleanup.',
          },
          {
            prompt: 'What is the cleanup function returned from an effect for?',
            options: [
              'Undoing what the effect set up, such as removing a listener or cancelling a request',
              'Clearing the component’s state',
              'Deleting the component from the DOM',
              'Resetting the dependency array',
            ],
            correct: 0,
            explanation:
              'React runs the cleanup before the effect runs again and when the component unmounts, so subscriptions, timers and listeners do not leak.',
          },
          {
            prompt:
              'An effect reads `userId` but its dependency array is `[]`. What happens when userId changes?',
            options: [
              'The effect re-runs automatically',
              'React throws an error',
              'The effect keeps using the stale userId from the first render',
              'The component unmounts',
            ],
            correct: 2,
            explanation:
              'The effect closed over the first render’s userId and never re-runs. Every reactive value the effect reads belongs in the dependency array.',
          },
          {
            prompt: 'Which causes an infinite render loop?',
            options: [
              'An effect with no dependency array that calls a state setter unconditionally',
              'A component with two useState calls',
              'Passing a callback as a prop',
              'Rendering a list with keys',
            ],
            correct: 0,
            explanation:
              'With no array the effect runs after every render; setting state causes another render, which runs the effect again, and so on.',
          },
          {
            prompt: 'Data fetched in an effect can arrive out of order when the input changes quickly. A common fix is:',
            options: [
              'Removing the dependency array',
              'Fetching inside the render body',
              'Using setTimeout before each fetch',
              'Ignoring or aborting stale responses in the effect’s cleanup',
            ],
            correct: 3,
            explanation:
              'Set an `ignore` flag or call AbortController.abort() in the cleanup, so a slow earlier response cannot overwrite the result for the latest input.',
          },
          {
            prompt: 'When do you NOT need an effect?',
            options: [
              'Subscribing to a browser event',
              'Transforming data for rendering, or responding to a user event',
              'Connecting to a WebSocket',
              'Synchronising with a third-party widget',
            ],
            correct: 1,
            explanation:
              'Effects are for synchronising with systems outside React. Derived data belongs in render, and work caused by a click belongs in the event handler.',
          },
        ],
      },
    ],
  },
];

export const FAQ_SEED = [
  {
    slug: 'course-and-format',
    name: 'Course and format',
    faqs: [
      {
        question: 'Is the course live or recorded?',
        answer:
          'Both. Each chapter is taught in recorded sub-chapters that you watch in order. Faculty also hold scheduled live classes for questions, code reviews and new releases in the ecosystem; recordings of those classes are added to the course afterwards.',
      },
      {
        question: 'Who is the course for?',
        answer:
          'Aspiring developers, career switchers, computer science students and bootcamp graduates who want a solid, end-to-end command of building web applications with JavaScript, React, Node.js and SQL.',
      },
      {
        question: 'Do I need prior programming experience?',
        answer:
          'No. The course starts from how JavaScript values and functions work. If you have written some code before, the early chapters move quickly and fill in the gaps that tutorials often skip.',
      },
      {
        question: 'Can I skip ahead to a later chapter?',
        answer:
          'No. Sub-chapters open in order: each one opens after you have watched the previous video in full and passed its test. This keeps the course cumulative, since later topics such as React state, APIs and authentication build on the JavaScript chapters.',
      },
    ],
  },
  {
    slug: 'access-and-devices',
    name: 'Access and devices',
    faqs: [
      {
        question: 'How long do I have access?',
        answer:
          'For the validity period stated on the pricing page, counted from the date of payment.',
      },
      {
        question: 'Can I download the videos or PDFs?',
        answer:
          'No. Videos stream with DRM protection and study PDFs open in the in-app viewer. Both carry your name as a watermark. Code samples shown in lectures are yours to type out and experiment with.',
      },
      {
        question: 'Can I use the course on my phone and my laptop?',
        answer:
          'Yes, on any recent browser, though you will want a laptop or desktop for the coding exercises. Your account can be signed in on one device at a time; signing in on another device signs out the first. Sharing an account is not permitted.',
      },
      {
        question: 'Do I need to register before buying?',
        answer:
          'Yes. Registration is free and takes a minute. You need a confirmed email address before you can pay for a course.',
      },
    ],
  },
  {
    slug: 'tests-and-certificate',
    name: 'Tests and certificate',
    faqs: [
      {
        question: 'How do the tests work?',
        answer:
          'After each video you answer three questions drawn from a set of six. Two correct answers open the next sub-chapter. If an answer is wrong, the correct option and a short explanation are shown straight away.',
      },
      {
        question: 'Is the certificate an accredited qualification?',
        answer:
          'No. It records that you completed the course and passed every test. It can be verified on this site using the certificate number, and you can link to it from your CV or portfolio.',
      },
      {
        question: 'How can someone check my certificate?',
        answer:
          'Each certificate has a number and a QR code. Anyone can enter the number on the Verify certificate page of this website to see the name, course and completion date.',
      },
    ],
  },
  {
    slug: 'payments-and-invoices',
    name: 'Payments and invoices',
    faqs: [
      {
        question: 'Will I receive an invoice?',
        answer:
          'Yes. A tax invoice is emailed after payment and is available in your dashboard. Enter your GSTIN at checkout if you need a B2B invoice for your employer.',
      },
      {
        question: 'How do coupons and tax work together?',
        answer:
          'A coupon reduces the taxable value of the course, and GST at 18% is charged on the reduced amount. The pricing page shows the full breakup before you pay.',
      },
      {
        question: 'What is the refund policy?',
        answer:
          'You can cancel within 7 days of payment for a full refund if you have watched no more than 10% of the recorded content. The Refund and Cancellation Policy has the details.',
      },
    ],
  },
];

/** Display order of the legal pages; text is in legal-drafts.ts. */
export const LEGAL_DOCUMENTS = [
  'terms',
  'privacy',
  'refund',
  'shipping',
  'disclaimer',
  'cookies',
  'grievance',
  'acceptable-use',
  'referral-terms',
  'coupon-terms',
  'community-guidelines',
  'certificate-policy',
] as const;

/** Chapters not yet recorded; shown on the course page as planned. */
export const PLANNED_CHAPTERS = [
  'Web fundamentals: semantic HTML and modern CSS layout',
  'The DOM and browser APIs',
  'State management beyond useState',
  'TypeScript in practice',
  'Node.js and Express',
  'Databases and SQL',
  'Designing REST APIs',
  'Authentication, sessions and security basics',
  'Testing and debugging',
  'Performance and accessibility',
  'Deployment and DevOps basics: Docker, CI and hosting',
];
