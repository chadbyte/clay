// Read the same frame whether Chromium gives it a dedicated target or shares the parent.
module.exports = async function frameAccessibility(page, frame) {
  var session, frameId;
  try {
    session = await page.context().newCDPSession(frame);
  } catch (error) {
    if (!error.message.includes('does not have a separate CDP session')) throw error;
    session = await page.context().newCDPSession(page);
    try {
      var tree = await session.send('Page.getFrameTree');
      var children = tree.frameTree.childFrames || [];
      if (children.length !== 1 || frame.parentFrame() !== page.mainFrame() ||
          children[0].frame.url !== frame.url() || frame.isDetached()) throw error;
      frameId = children[0].frame.id;
    } catch (failure) {
      await session.detach();
      throw failure;
    }
  }
  return {
    read: function () {
      return session.send('Accessibility.getFullAXTree', frameId ? {frameId:frameId} : {});
    },
    detach: function () { return session.detach(); }
  };
};
