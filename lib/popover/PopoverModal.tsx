/**
 * React binding of modal.js: <Modal> renders the <popover-modal> web component, every prop is one of its
 * attributes (see modal.ts for what each one does). No stylesheet: the look is inside of the element.
 *
 *   import { Modal } from "./popover/PopoverModal.tsx"; // + modal.js next to it
 *
 *   const [open, setOpen] = useState(false);
 *
 *   <button onClick={() => setOpen(true)}>Delete</button>
 *
 *   <Modal
 *     open={open}
 *     onClose={() => setOpen(false)}
 *     header="Delete the file?"
 *     width="400px"
 *     footer={
 *       <>
 *         <button onClick={() => setOpen(false)}>Cancel</button>
 *         <button onClick={remove}>Delete</button>
 *       </>
 *     }
 *   >
 *     <p>This can not be undone.</p>
 *   </Modal>
 *
 *   attribute of <popover-modal>   prop of <Modal>
 *   open                           open            with it the modal is controlled: it closes only when the
 *                                                  parent sets open={false}, onClose says when it is asked to
 *   header="text" / slot="header"  header          text or any node
 *   slot="footer"                  footer          any node: buttons, text
 *   width="500px"                  width           "500px", "90%", 500 (px)
 *   backdrop="false"               backdrop        default true
 *   light-dismiss                  lightDismiss    default false
 *   close-button="false"           closeButton     default true
 *   animation="scale"              animation       "none" (default), "scale", "fade", "slide-up", "slide-down"
 *   buttons="right"                buttons         "right" (default), "left", "center", "between"
 *   event close                    onClose(reason) "escape" | "close-button" | "backdrop" | "invoker"
 *   event toggle                   onToggle(open)  after it opened / closed, whatever did it
 *
 * Without the open prop the modal is uncontrolled, exactly like the element: give it an id and open / close
 * it with <button popoverTarget="id">, or through a ref: ref.current.show().
 *
 * The modal stays mounted while closed (hidden by the browser), so the exit can be animated and the state of
 * its content is kept. It is rendered in the top layer: no portal needed, put it anywhere.
 *
 * TypeScript: this file also declares the <popover-modal> tag for JSX, to use the element directly.
 */
import { useCallback, useEffect, useRef } from "react";
import type {
  DetailedHTMLProps,
  HTMLAttributes,
  ReactNode,
  Ref,
} from "react";

import "./modal.js";
import type {
  ModalAnimation,
  ModalButtons,
  ModalCloseEvent,
  ModalCloseReason,
  ModalElement,
} from "./modal.js";

export type {
  ModalAnimation,
  ModalButtons,
  ModalCloseReason,
  ModalElement,
} from "./modal.js";

export type ModalProps = Omit<
  HTMLAttributes<ModalElement>,
  "onToggle" | "children"
> & {
  /** shown or not. Given: controlled (close it in onClose). Not given: the element keeps its own state */
  open?: boolean;
  /**
   * the modal was asked to close: Esc, the × button, the backdrop (with lightDismiss), or "invoker": it was
   * already closed by a popoverTargetAction="hide" button / hidePopover()
   */
  onClose?: (reason: ModalCloseReason | "invoker") => void;
  /** after the modal opened / closed */
  onToggle?: (open: boolean) => void;
  /** any css length ("500px", "90%"), a number is px. Default 500px */
  width?: string | number;
  /** title: text or any node. None: no header bar */
  header?: ReactNode;
  /** buttons and / or text. None: no footer bar */
  footer?: ReactNode;
  /** the content: scrolls when it is taller than the window */
  children?: ReactNode;
  /** dimmed and blurred layer which blocks the page. false: the page stays usable. Default true */
  backdrop?: boolean;
  /** a click on the backdrop closes the modal. Default false */
  lightDismiss?: boolean;
  /** the × in the header. Default true */
  closeButton?: boolean;
  /** entry and exit. Default "none" */
  animation?: ModalAnimation;
  /** where the footer puts its content. Default "right" */
  buttons?: ModalButtons;
  /** the <popover-modal> element: show(), close(), toggle(), open */
  ref?: Ref<ModalElement>;
};

export function Modal({
  open,
  onClose,
  onToggle,
  width,
  header,
  footer,
  children,
  backdrop = true,
  lightDismiss = false,
  closeButton = true,
  animation,
  buttons,
  ref,
  ...rest
}: ModalProps) {
  const element = useRef<ModalElement | null>(null);

  // the props of the last render, for the listeners
  const latest = useRef({ open, onClose, onToggle });
  useEffect(() => {
    latest.current = { open, onClose, onToggle };
  });

  const setElement = useCallback(
    (modal: ModalElement | null) => {
      element.current = modal;
      if (typeof ref === "function") ref(modal);
      else if (ref) ref.current = modal;
    },
    [ref],
  );

  useEffect(() => {
    const modal = element.current!;
    // an uncontrolled modal closes itself after "close": that toggle is not news
    let asked = false;

    const close = (event: Event) => {
      const { open, onClose } = latest.current;
      if (open === undefined) asked = true;
      else event.preventDefault(); // controlled: only the parent closes it
      onClose?.((event as ModalCloseEvent).detail.reason);
    };

    const toggle = () => {
      const { open, onClose, onToggle } = latest.current;
      // closed by something which does not ask (an invoker button, hidePopover()) and not by the parent
      if (!modal.open && open !== false && !asked) onClose?.("invoker");
      asked = false;
      onToggle?.(modal.open);
    };

    modal.addEventListener("close", close);
    modal.addEventListener("toggle", toggle);
    return () => {
      modal.removeEventListener("close", close);
      modal.removeEventListener("toggle", toggle);
    };
  }, []);

  // controlled: the element follows the prop, after every render
  useEffect(() => {
    const modal = element.current!;
    if (open !== undefined && modal.open !== open) modal.open = open;
  });

  const has = (node: ReactNode) =>
    node !== undefined && node !== null && node !== false;

  return (
    <popover-modal
      ref={setElement}
      width={typeof width === "number" ? `${width}px` : width}
      backdrop={backdrop ? undefined : "false"}
      light-dismiss={lightDismiss ? "true" : undefined}
      close-button={closeButton ? undefined : "false"}
      animation={animation}
      buttons={buttons}
      {...rest}
    >
      {/* display: contents: no box of their own, the element lays out what is inside (buttons="between") */}
      {has(header) && (
        <div slot="header" style={{ display: "contents" }}>
          {header}
        </div>
      )}
      {children}
      {has(footer) && (
        <div slot="footer" style={{ display: "contents" }}>
          {footer}
        </div>
      )}
    </popover-modal>
  );
}

export default Modal;

type Flag = "" | "true" | "false";

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- module augmentation: this is how JSX tags are declared
  namespace JSX {
    interface IntrinsicElements {
      /** the web component of modal.js, for those who prefer the element to <Modal> */
      "popover-modal": DetailedHTMLProps<
        HTMLAttributes<ModalElement>,
        ModalElement
      > & {
        open?: boolean;
        header?: string;
        width?: string;
        backdrop?: Flag;
        "light-dismiss"?: Flag;
        "close-button"?: Flag;
        animation?: ModalAnimation;
        buttons?: ModalButtons;
      };
    }
  }
}
