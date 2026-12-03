(function (root) {
  const PIECE_SETS = {
    kawaii: {
      label: "Kawaii Stickers",
      pieces: {
        wP: { src: "/assets/chess/pieces/wP.png", label: "My Melody (White Pawn)" },
        wR: { src: "/assets/chess/pieces/wR.png", label: "Pompompurin (White Rook)" },
        wN: { src: "/assets/chess/pieces/wN.png", label: "Pochacco (White Knight)" },
        wB: { src: "/assets/chess/pieces/wB.png", label: "Little Twin Stars (White Bishop)" },
        wQ: { src: "/assets/chess/pieces/wQ.png", label: "Cinnamoroll (White Queen)", crown: true },
        wK: { src: "/assets/chess/pieces/wK.png", label: "Hello Kitty (White King)", crown: true },
        bP: { src: "/assets/chess/pieces/bP.png", label: "Kuromi (Black Pawn)" },
        bR: { src: "/assets/chess/pieces/bR.png", label: "Tuxedosam (Black Rook)" },
        bN: { src: "/assets/chess/pieces/bN.png", label: "Keroppi (Black Knight)" },
        bB: { src: "/assets/chess/pieces/bB.png", label: "Pink Sheep (Black Bishop)" },
        bQ: { src: "/assets/chess/pieces/bQ.png", label: "Chococat (Black Queen)", crown: true },
        bK: { src: "/assets/chess/pieces/bK.png", label: "Badtz-Maru (Black King)", crown: true },
      },
    },
    classic: {
      label: "Classic Pieces",
      pieces: {
        wK: { glyph: "♔", label: "White King" },
        wQ: { glyph: "♕", label: "White Queen" },
        wR: { glyph: "♖", label: "White Rook" },
        wB: { glyph: "♗", label: "White Bishop" },
        wN: { glyph: "♘", label: "White Knight" },
        wP: { glyph: "♙", label: "White Pawn" },
        bK: { glyph: "♚", label: "Black King" },
        bQ: { glyph: "♛", label: "Black Queen" },
        bR: { glyph: "♜", label: "Black Rook" },
        bB: { glyph: "♝", label: "Black Bishop" },
        bN: { glyph: "♞", label: "Black Knight" },
        bP: { glyph: "♟", label: "Black Pawn" },
      },
    },
  };

  const BOARD_SKINS = {
    pink: {
      label: "Pink",
      light: "#ffc4e1",
      dark: "#1f181d",
      frame: "#f22f84",
      frameInner: "#b5185c",
      labelColor: "#ffffff",
    },
    classic: {
      label: "Classic",
      light: "#f2ebd9",
      dark: "#261d17",
      frame: "#4b2912",
      frameInner: "#c89b6e",
      labelColor: "#f7ecd7",
    },
  };

  const api = { PIECE_SETS, BOARD_SKINS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HWMChessConfig = api;
})(typeof window !== "undefined" ? window : globalThis);
