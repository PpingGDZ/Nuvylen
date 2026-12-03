!include nsDialogs.nsh

!ifndef BUILD_UNINSTALLER
!include "${PROJECT_DIR}\scripts\installer-languages.nsh"
Var NuvylenDesktopControl
Var NuvylenStartMenuControl
Var NuvylenDesktopChoice
Var NuvylenStartMenuChoice

!macro customInit
  StrCpy $NuvylenDesktopChoice ${BST_CHECKED}
  StrCpy $NuvylenStartMenuChoice ${BST_CHECKED}
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/NuvylenNoShortcuts" $R1
  ${IfNot} ${Errors}
    StrCpy $NuvylenDesktopChoice ${BST_UNCHECKED}
    StrCpy $NuvylenStartMenuChoice ${BST_UNCHECKED}
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom NuvylenShortcutPage NuvylenShortcutPageLeave

Function NuvylenShortcutPage
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "$(NuvylenShortcut0)" "$(NuvylenShortcut1)"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateCheckbox} 0 12u 100% 20u "$(NuvylenShortcut2)"
  Pop $NuvylenDesktopControl
  ${NSD_SetState} $NuvylenDesktopControl $NuvylenDesktopChoice
  ${NSD_CreateCheckbox} 0 42u 100% 20u "$(NuvylenShortcut3)"
  Pop $NuvylenStartMenuControl
  ${NSD_SetState} $NuvylenStartMenuControl $NuvylenStartMenuChoice
  nsDialogs::Show
FunctionEnd

Function NuvylenShortcutPageLeave
  ${NSD_GetState} $NuvylenDesktopControl $NuvylenDesktopChoice
  ${NSD_GetState} $NuvylenStartMenuControl $NuvylenStartMenuChoice
FunctionEnd
!macroend

!macro customInstall
  ${IfNot} ${isUpdated}
    ${If} $NuvylenDesktopChoice == ${BST_UNCHECKED}
      Delete "$newDesktopLink"
    ${EndIf}
    ${If} $NuvylenStartMenuChoice == ${BST_UNCHECKED}
      Delete "$newStartMenuLink"
      StrCpy $launchLink "$appExe"
    ${EndIf}
  ${EndIf}
!macroend
!endif
